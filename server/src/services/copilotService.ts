import crypto from 'node:crypto'
import {
  CUSTOM_OPTION_ID,
  CUSTOM_OPTION_LABEL,
  EKB_MENTION_SOURCE,
  copilotSessionSchema,
  ensureCustomOption,
  hasEkbReference,
  multipleChoiceQuestionSchema,
  type CatalogTableDetail,
  type CopilotAnswerInput,
  type CopilotMessage,
  type CopilotSession,
  type CopilotStreamEvent,
  type CopilotTurnInput,
  type CopilotTurnResponse,
  type MultipleChoiceQuestion,
  type OntologyProposalBatch,
  type TableCluster,
} from '@shared'
import type { DatabaseAdapter } from '../db/adapter.js'
import type { DataAgentHumanFeedbackItem, DataAgentService } from './dataAgentService.js'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'
import {
  assembleCatalogPromptContext,
  parseAndRepairProposalBatch,
  type ProposalService,
} from './proposalService.js'
import {
  buildWorkspaceSkillsContext,
  formatWorkspaceSkillsPromptSection,
} from './workspaceSkillContext.js'

const MAX_DIRECT_TABLES = 25
const MAX_CLUSTER_SIZE = 15
const HITL_QUESTION_PREFIX = 'da_hitl:'

/**
 * Clusters >25 tables into cohesive business sub-themes using OpenMetadata domain,
 * schema hierarchy, lineage connectedness, and table naming prefixes.
 */
export function clusterTablesByTheme(tables: CatalogTableDetail[]): TableCluster[] {
  const groups = new Map<string, CatalogTableDetail[]>()

  for (const tbl of tables) {
    const domainPart = tbl.domainName?.trim() || tbl.schemaName?.trim() || 'general'
    const prefix = tbl.name.split('_')[0] || tbl.name
    const key = `${domainPart}::${tbl.schemaName || 'default'}`
    const list = groups.get(key) ?? []
    list.push(tbl)
    groups.set(key, list)
    void prefix
  }

  const clusters: TableCluster[] = []
  let seq = 0

  for (const [key, list] of groups.entries()) {
    const [domainLabel, schemaLabel] = key.split('::')
    if (list.length <= MAX_CLUSTER_SIZE) {
      seq += 1
      clusters.push({
        id: `cluster_${seq}`,
        name: `${domainLabel} (${schemaLabel})`,
        description: `${list.length} table(s): ${list.slice(0, 4).map((t) => t.name).join(', ')}${list.length > 4 ? '…' : ''}`,
        tableFqns: list.map((t) => t.fullyQualifiedName),
        drafted: false,
      })
    } else {
      // Split large schema groups into balanced sub-batches <= MAX_CLUSTER_SIZE
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name))
      for (let i = 0; i < sorted.length; i += MAX_CLUSTER_SIZE) {
        const chunk = sorted.slice(i, i + MAX_CLUSTER_SIZE)
        seq += 1
        clusters.push({
          id: `cluster_${seq}`,
          name: `${domainLabel} · ${schemaLabel} (Part ${Math.floor(i / MAX_CLUSTER_SIZE) + 1})`,
          description: `${chunk.length} table(s): ${chunk.slice(0, 4).map((t) => t.name).join(', ')}${chunk.length > 4 ? '…' : ''}`,
          tableFqns: chunk.map((t) => t.fullyQualifiedName),
          drafted: false,
        })
      }
    }
  }

  return clusters
}

function mergeProposalBatches(
  existing: OntologyProposalBatch | null,
  incoming: OntologyProposalBatch,
): OntologyProposalBatch {
  if (!existing) return incoming
  const pendingExisting = existing.items.filter((i) => i.status === 'pending')
  const incomingKeys = new Set(incoming.items.map((i) => `${i.entityType}:${i.targetId}`))
  const preserved = pendingExisting.filter(
    (i) => !incomingKeys.has(`${i.entityType}:${i.targetId}`),
  )
  return {
    ...incoming,
    items: [...preserved, ...incoming.items],
  }
}

function extractCopilotJson(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fence ? fence[1].trim() : trimmed
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(candidate.slice(first, last + 1)) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

function convertHitlToQuestions(items: DataAgentHumanFeedbackItem[]): MultipleChoiceQuestion[] {
  return items.map((item) => {
    const opts =
      item.options && item.options.length > 0
        ? item.options.map((label, idx) => ({
            id: `opt_${idx + 1}`,
            label,
            description: '',
            recommended: idx === 0,
            isCustom: false,
          }))
        : [
            {
              id: 'opt_confirm',
              label: 'Confirm / Continue',
              description: '',
              recommended: true,
              isCustom: false,
            },
          ]

    return ensureCustomOption(
      multipleChoiceQuestionSchema.parse({
        id: `${HITL_QUESTION_PREFIX}${item.interruptId}`,
        prompt: item.validationError ? `${item.message} (${item.validationError})` : item.message,
        multiSelect: false,
        category: 'disambiguation',
        options: opts,
        answered: false,
        selectedOptionIds: [],
        customText: '',
      }),
    )
  })
}

function parseQuestions(rawQuestions: unknown): MultipleChoiceQuestion[] {
  if (!Array.isArray(rawQuestions)) return []
  const result: MultipleChoiceQuestion[] = []
  rawQuestions.forEach((raw, idx) => {
    if (typeof raw !== 'object' || raw === null) return
    const rec = raw as Record<string, unknown>
    const rawOptions = Array.isArray(rec.options) ? rec.options : []
    const options = rawOptions
      .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null)
      .map((o, oIdx) => ({
        id: String(o.id ?? `opt_${oIdx + 1}`),
        label: String(o.label ?? o.text ?? `Option ${oIdx + 1}`),
        description: String(o.description ?? ''),
        recommended: Boolean(o.recommended),
        isCustom: Boolean(o.isCustom),
      }))
    if (options.length === 0) return
    const parsed = multipleChoiceQuestionSchema.parse({
      id: String(rec.id ?? `q_${idx + 1}_${crypto.randomUUID().slice(0, 4)}`),
      prompt: String(rec.prompt ?? rec.question ?? 'Please clarify modeling preference:'),
      multiSelect: Boolean(rec.multiSelect),
      category: ['disambiguation', 'cluster_selection', 'binding', 'rule'].includes(
        String(rec.category),
      )
        ? rec.category
        : 'disambiguation',
      options,
      answered: false,
      selectedOptionIds: [],
      customText: '',
    })
    result.push(ensureCustomOption(parsed))
  })
  return result
}

export class CopilotService {
  private readonly activeRuns = new Map<string, AbortController>()

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly workspaces: OntologyWorkspaceService,
    private readonly omSettings: OpenMetadataSettingsService,
    private readonly dataAgent: DataAgentService,
    private readonly proposals: ProposalService,
  ) {}

  cancelActiveTurn(workspaceId: string): boolean {
    const ctrl = this.activeRuns.get(workspaceId)
    if (!ctrl) return false
    ctrl.abort()
    this.activeRuns.delete(workspaceId)
    return true
  }

  async getSession(workspaceId: string): Promise<CopilotSession> {
    await this.workspaces.getWorkspace(workspaceId)
    const row = await this.db.queryOne<{
      messages_json: string
      clusters_json: string | null
      updated_at: string
    }>('SELECT messages_json, clusters_json, updated_at FROM copilot_sessions WHERE workspace_id = $1', [
      workspaceId,
    ])

    if (!row) {
      return {
        workspaceId,
        messages: [],
        clusters: [],
        updatedAt: new Date().toISOString(),
      }
    }

    return copilotSessionSchema.parse({
      workspaceId,
      messages: JSON.parse(row.messages_json || '[]'),
      clusters: row.clusters_json ? JSON.parse(row.clusters_json) : [],
      updatedAt: row.updated_at,
    })
  }

  private async saveSession(session: CopilotSession): Promise<CopilotSession> {
    const now = new Date().toISOString()
    const next: CopilotSession = { ...session, updatedAt: now }
    const exists = await this.db.queryOne<{ workspace_id: string }>(
      'SELECT workspace_id FROM copilot_sessions WHERE workspace_id = $1',
      [session.workspaceId],
    )
    if (exists) {
      await this.db.execute(
        'UPDATE copilot_sessions SET messages_json = $1, clusters_json = $2, updated_at = $3 WHERE workspace_id = $4',
        [JSON.stringify(next.messages), JSON.stringify(next.clusters), now, session.workspaceId],
      )
    } else {
      await this.db.execute(
        'INSERT INTO copilot_sessions (workspace_id, messages_json, clusters_json, updated_at) VALUES ($1, $2, $3, $4)',
        [session.workspaceId, JSON.stringify(next.messages), JSON.stringify(next.clusters), now],
      )
    }
    return next
  }

  private markQuestionsAnswered(session: CopilotSession, answers: CopilotAnswerInput[]): string[] {
    const summaryLines: string[] = []
    for (const ans of answers) {
      for (const msg of session.messages) {
        const q = msg.questions.find((item) => item.id === ans.questionId)
        if (!q) continue
        q.answered = true
        q.selectedOptionIds = ans.selectedOptionIds
        q.customText = ans.customText ?? ''
        const chosenLabels = ans.selectedOptionIds.map((optId) => {
          if (optId === CUSTOM_OPTION_ID) {
            return `${CUSTOM_OPTION_LABEL} (${ans.customText || 'not provided'})`
          }
          return q.options.find((o) => o.id === optId)?.label ?? optId
        })
        summaryLines.push(`Q: ${q.prompt} -> A: ${chosenLabels.join(', ')}`)
      }
    }
    return summaryLines
  }

  async runTurn(workspaceId: string, input: CopilotTurnInput): Promise<CopilotTurnResponse> {
    return this.runTurnStream(workspaceId, input)
  }

  async runTurnStream(
    workspaceId: string,
    input: CopilotTurnInput,
    onEvent?: (event: CopilotStreamEvent) => void,
    externalSignal?: AbortSignal,
  ): Promise<CopilotTurnResponse> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const session = await this.getSession(workspaceId)
    const existingProposal = await this.proposals.getPendingProposal(workspaceId)
    const now = new Date().toISOString()

    // Case 1: Initial drafting with >25 selected tables -> automatic thematic clustering first!
    if (input.triggerInitialDraft && workspace.selectedTables.length > MAX_DIRECT_TABLES) {
      const client = await this.omSettings.getClient()
      const tableDetails = await Promise.all(
        workspace.selectedTables.map(async (fqn) => {
          try {
            return await client.getTableDetail(fqn)
          } catch {
            const parts = fqn.split('.')
            return {
              id: fqn,
              name: parts[parts.length - 1] ?? fqn,
              fullyQualifiedName: fqn,
              tableType: 'Table' as const,
              domainFqn: null,
              domainName: null,
              serviceName: parts[0] ?? 'default',
              databaseName: parts[1] ?? 'default',
              schemaName: parts[2] ?? 'public',
              description: '',
              columnCount: 0,
              tags: [],
              columns: [],
              upstreamLineage: [],
              downstreamLineage: [],
              sampleRowCount: 0,
              piiMaskedColumnCount: 0,
            }
          }
        }),
      )

      const clusters = clusterTablesByTheme(tableDetails)
      session.clusters = clusters

      const clusterQuestion: MultipleChoiceQuestion = ensureCustomOption({
        id: `q_cluster_${crypto.randomUUID().slice(0, 6)}`,
        prompt: `Selected ${workspace.selectedTables.length} tables (exceeds the single-turn limit of 25). Grouped into ${clusters.length} business themes. Choose which theme to draft first:`,
        multiSelect: false,
        category: 'cluster_selection',
        answered: false,
        selectedOptionIds: [],
        customText: '',
        options: clusters.map((c, idx) => ({
          id: c.id,
          label: `${c.name} (${c.tableFqns.length} tables)`,
          description: c.description,
          recommended: idx === 0,
          isCustom: false,
        })),
      })

      session.messages.push({
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        role: 'assistant',
        content: `Detected ${workspace.selectedTables.length} catalog tables. To keep prompt quality high and canvas diffs readable, I clustered them into ${clusters.length} thematic groups. Pick a cluster below to draft incrementally.`,
        createdAt: now,
        questions: [clusterQuestion],
        proposalBatchId: null,
        toolEvents: [],
      })

      const savedSession = await this.saveSession(session)
      const response: CopilotTurnResponse = {
        session: savedSession,
        proposal: existingProposal,
        clustered: true,
      }
      onEvent?.({ type: 'turn_completed', response })
      return response
    }

    // Track per-workspace AbortController so cancel route & client disconnect abort cleanly
    const runController = new AbortController()
    this.activeRuns.set(workspaceId, runController)
    const onExternalAbort = () => runController.abort()
    if (externalSignal) {
      if (externalSignal.aborted) {
        this.activeRuns.delete(workspaceId)
        throw new Error('Copilot turn cancelled.')
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }

    try {
      // Record user answers / chat message
      const answerSummaries = input.answers?.length
        ? this.markQuestionsAnswered(session, input.answers)
        : []

      // Case 1b: Direct initial draft with <= 25 tables -> run dedicated INITIAL_DRAFT workflow with live streaming progress!
      if (
        input.triggerInitialDraft &&
        !input.message?.trim() &&
        !input.answers?.length &&
        workspace.selectedTables.length > 0 &&
        workspace.selectedTables.length <= MAX_DIRECT_TABLES
      ) {
        session.messages.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          role: 'user',
          content: `Generate initial ontology draft for ${workspace.selectedTables.length} selected table(s).`,
          createdAt: now,
          questions: [],
          proposalBatchId: null,
          toolEvents: [],
        })

        const { batch: draftBatch, toolEvents, assistantSummary } =
          await this.proposals.generateInitialDraft(workspaceId, {
            source: 'initial_draft',
            onEvent,
            signal: runController.signal,
          })

        const merged = mergeProposalBatches(existingProposal, draftBatch)
        await this.proposals.saveProposalBatch(workspaceId, merged)

        session.messages.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          role: 'assistant',
          content:
            assistantSummary ||
            `Generated ${draftBatch.items.length} ontology proposal item(s) (${draftBatch.summary}) and rendered inline diffs on the canvas.`,
          createdAt: new Date().toISOString(),
          questions: [],
          proposalBatchId: merged.id,
          toolEvents,
        })

        const savedSession = await this.saveSession(session)
        const response: CopilotTurnResponse = {
          session: savedSession,
          proposal: merged,
          clustered: false,
        }
        onEvent?.({ type: 'turn_completed', response })
        return response
      }

      // Check if an answer selected a table cluster for batch drafting!
      if (input.answers?.length && session.clusters.length > 0) {
        for (const ans of input.answers) {
          const chosenCluster = session.clusters.find((c) => ans.selectedOptionIds.includes(c.id))
          if (chosenCluster) {
            session.messages.push({
              id: `msg_${crypto.randomUUID().slice(0, 8)}`,
              role: 'user',
              content: `Draft cluster: ${chosenCluster.name} (${chosenCluster.tableFqns.length} tables)`,
              createdAt: now,
              questions: [],
              proposalBatchId: null,
              toolEvents: [],
            })

            const { batch: clusterBatch } = await this.proposals.generateInitialDraft(workspaceId, {
              tableFqns: chosenCluster.tableFqns,
              instruction: `Focus on business sub-theme "${chosenCluster.name}" while preserving all existing Draft elements.`,
              source: 'cluster_draft',
              onEvent,
              signal: runController.signal,
            })

            const merged = mergeProposalBatches(existingProposal, clusterBatch)
            await this.proposals.saveProposalBatch(workspaceId, merged)
            chosenCluster.drafted = true

            const remainingClusters = session.clusters.filter((c) => !c.drafted)
            const nextQuestions: MultipleChoiceQuestion[] =
              remainingClusters.length > 0
                ? [
                    ensureCustomOption({
                      id: `q_cluster_next_${crypto.randomUUID().slice(0, 6)}`,
                      prompt: `Draft proposal for "${chosenCluster.name}" is ready. Which business theme would you like to draft next?`,
                      multiSelect: false,
                      category: 'cluster_selection',
                      answered: false,
                      selectedOptionIds: [],
                      customText: '',
                      options: remainingClusters.map((c, idx) => ({
                        id: c.id,
                        label: `${c.name} (${c.tableFqns.length} tables)`,
                        description: c.description,
                        recommended: idx === 0,
                        isCustom: false,
                      })),
                    }),
                  ]
                : []

            session.messages.push({
              id: `msg_${crypto.randomUUID().slice(0, 8)}`,
              role: 'assistant',
              content: `Generated ${clusterBatch.items.length} proposal change(s) for cluster "${chosenCluster.name}" and rendered them inline on the canvas.`,
              createdAt: new Date().toISOString(),
              questions: nextQuestions,
              proposalBatchId: merged.id,
              toolEvents: [],
            })

            const savedSession = await this.saveSession(session)
            const response: CopilotTurnResponse = {
              session: savedSession,
              proposal: merged,
              clustered: true,
            }
            onEvent?.({ type: 'turn_completed', response })
            return response
          }
        }
      }

      // Check if answers resolve native DataAgent HITL human_feedback interrupts
      const hitlResumeAnswers: Record<string, string> = {}
      if (input.answers?.length) {
        for (const ans of input.answers) {
          if (ans.questionId.startsWith(HITL_QUESTION_PREFIX)) {
            const interruptId = ans.questionId.slice(HITL_QUESTION_PREFIX.length)
            const q = session.messages
              .flatMap((m) => m.questions)
              .find((item) => item.id === ans.questionId)
            const resolvedLabels = ans.selectedOptionIds.map((optId) => {
              if (optId === CUSTOM_OPTION_ID) return ans.customText || 'Custom'
              return q?.options.find((o) => o.id === optId)?.label ?? optId
            })
            hitlResumeAnswers[interruptId] = resolvedLabels.join(', ')
          }
        }
      }

      const userContentParts: string[] = []
      if (answerSummaries.length > 0) userContentParts.push(answerSummaries.join('\n'))
      if (input.message?.trim()) userContentParts.push(input.message.trim())
      if (input.triggerInitialDraft && userContentParts.length === 0) {
        userContentParts.push(
          'Generate initial ontology draft and highlight any semantic or binding ambiguities.',
        )
      }
      const userText = userContentParts.join('\n')

      const ekbRequested = hasEkbReference({ message: userText, sources: input.sources })

      if (userText) {
        session.messages.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          role: 'user',
          content: userText,
          createdAt: now,
          questions: [],
          proposalBatchId: null,
          toolEvents: [],
          ...(ekbRequested ? { sources: ['ekb' as const] } : {}),
        })
      }

      const threadId = `steward-ws-${workspaceId}`
      const skillsContext = buildWorkspaceSkillsContext(workspace.name, workspace.skills)
      const runContext = ekbRequested
        ? [
            ...skillsContext,
            {
              description: `Connected External Knowledge Source: ${EKB_MENTION_SOURCE.label} (${EKB_MENTION_SOURCE.name})`,
              value:
                'The user explicitly connected @EKB (Enterprise Knowledge Base). Search the Enterprise Knowledge Base first to retrieve authoritative enterprise policies, domain glossaries, thresholds, and calculation definitions, cite the retrieved EKB documents in your answer, and ground all proposed Ontology Objects, Properties, Links, Metrics, and Business Filters in both the EKB findings and verified OpenMetadata schemas.',
            },
          ]
        : skillsContext
      let runResult

      if (Object.keys(hitlResumeAnswers).length > 0) {
        runResult = await this.dataAgent.runAgentStream({
          threadId,
          answers: hitlResumeAnswers,
          context: runContext,
          onEvent,
          signal: runController.signal,
        })
      } else {
        // Gather live PII-safe table context for selected tables (up to 25)
        let catalogContext = ''
        if (workspace.selectedTables.length > 0) {
          try {
            const client = await this.omSettings.getClient()
            const details = await Promise.all(
              workspace.selectedTables
                .slice(0, MAX_DIRECT_TABLES)
                .map((fqn) => client.getTableDetail(fqn)),
            )
            catalogContext = assembleCatalogPromptContext(details)
          } catch {
            catalogContext = '(OpenMetadata catalog details currently unavailable.)'
          }
        }

        const skillsPrompt = formatWorkspaceSkillsPromptSection(workspace.skills)
        const ekbDirective = ekbRequested
          ? [
              '[KNOWLEDGE_SOURCE: EKB (Enterprise Knowledge Base)]',
              'The user explicitly referenced @EKB. FIRST connect to and search the Enterprise Knowledge Base for domain policies, business definitions, regulatory thresholds, and KPI formulas relevant to this request.',
              'Cite the retrieved EKB document titles/IDs in your response and ground every proposed Object Type, Property, Link Type, Metric, and Business Filter in the retrieved EKB data verified against OpenMetadata schemas.',
            ].join('\n')
          : ''

        const promptMessage = [
          '[MODE: COPILOT_TURN]',
          'ALWAYS synchronize with the Latest Saved Workspace Draft Snapshot below — NEVER revert manual edits the user made to Objects, Properties, Links, Metrics, Business Filters, or Bindings.',
          'Call `steward-console__ask_modeling_questions` when modeling intent is ambiguous, and `steward-console__emit_modeling_proposal` whenever proposing draft changes.',
          '',
          `Workspace: ${workspace.name}${workspace.description ? ` — ${workspace.description}` : ''}`,
          ekbDirective ? `\n${ekbDirective}\n` : '',
          skillsPrompt ? `\n${skillsPrompt}\n` : '',
          'Latest Saved Workspace Draft Snapshot (includes latest manual canvas/table edits):',
          JSON.stringify(workspace.draft),
          '',
          'Currently Pending Unconfirmed Proposals (do not discard unrelated unconfirmed items):',
          JSON.stringify(existingProposal?.items.filter((i) => i.status === 'pending') ?? []),
          '',
          catalogContext ? `Catalog Metadata:\n${catalogContext}` : '',
          '',
          `User Request:\n${userText}`,
        ]
          .filter(Boolean)
          .join('\n')

        runResult = await this.dataAgent.runAgentStream({
          threadId,
          message: promptMessage,
          context: runContext,
          onEvent,
          signal: runController.signal,
        })
      }

      // Parse structured outputs (prefer explicit DataAgent tool outputs, fall back to JSON in finalText)
      const fallbackJson = extractCopilotJson(runResult.finalText)
      const replyText =
        (typeof fallbackJson?.reply === 'string' && fallbackJson.reply.trim()) ||
        runResult.finalText ||
        'Updated modeling suggestions based on your input.'

      const rawQuestions =
        runResult.questionsPayload ?? (Array.isArray(fallbackJson?.questions) ? fallbackJson.questions : [])
      const questions = [
        ...parseQuestions(rawQuestions),
        ...convertHitlToQuestions(runResult.pendingInteractions),
      ]

      const rawProposal =
        runResult.proposalPayload ??
        (fallbackJson?.proposal && typeof fallbackJson.proposal === 'object'
          ? (fallbackJson.proposal as Record<string, unknown>)
          : null)

      let activeProposal = existingProposal
      if (rawProposal) {
        const incomingBatch = parseAndRepairProposalBatch(
          JSON.stringify(rawProposal),
          workspaceId,
          workspace.draft,
          input.triggerInitialDraft ? 'initial_draft' : 'copilot_refinement',
        )
        if (incomingBatch.items.length > 0) {
          activeProposal = mergeProposalBatches(existingProposal, incomingBatch)
          await this.proposals.saveProposalBatch(workspaceId, activeProposal)
        }
      }

      const assistantMsg: CopilotMessage = {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
        questions,
        proposalBatchId: activeProposal?.id ?? null,
        toolEvents: runResult.toolEvents,
      }
      session.messages.push(assistantMsg)

      const savedSession = await this.saveSession(session)
      const response: CopilotTurnResponse = {
        session: savedSession,
        proposal: activeProposal,
        clustered: false,
      }
      onEvent?.({ type: 'turn_completed', response })
      return response
    } finally {
      this.activeRuns.delete(workspaceId)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }
}
