import crypto from 'node:crypto'
import {
  businessFilterSpecSchema,
  linkTypeBindingSchema,
  linkTypeSpecSchema,
  metricSpecSchema,
  objectTypeBindingSchema,
  objectTypeSpecSchema,
  ontologyProposalBatchSchema,
  propertyBindingSchema,
  propertySpecSchema,
  resolveProposalBatch,
  type CatalogTableDetail,
  type CopilotStreamEvent,
  type CopilotToolEvent,
  type OntologyDraft,
  type OntologyProposalBatch,
  type OntologyWorkspaceDetail,
  type ProposalItem,
} from '@shared'
import type { DatabaseAdapter } from '../db/adapter.js'
import { findSensitiveTag } from './openmetadataClient.js'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'
import type { DataAgentService } from './dataAgentService.js'
import {
  buildWorkspaceSkillsContext,
  formatWorkspaceSkillsPromptSection,
} from './workspaceSkillContext.js'

function slugId(prefix: string, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28)
  return `${prefix}_${slug || crypto.randomUUID().slice(0, 6)}`
}

function toApiName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'entity'
  )
}

/**
 * Builds a PII-safe catalog prompt summary for the LLM.
 * Guarantees that any column carrying sensitive classification tags NEVER leaks sample values.
 */
export function assembleCatalogPromptContext(tables: CatalogTableDetail[]): string {
  const sections: string[] = []
  for (const tbl of tables) {
    const lines: string[] = []
    lines.push(`### Table: ${tbl.fullyQualifiedName} (${tbl.tableType})`)
    if (tbl.domainName) lines.push(`Domain: ${tbl.domainFqn ?? tbl.domainName}`)
    if (tbl.description) lines.push(`Description: ${tbl.description}`)
    if (tbl.tags.length > 0) {
      lines.push(`Tags/Glossary: ${tbl.tags.map((t) => `${t.source}:${t.tagFQN}`).join(', ')}`)
    }
    lines.push('Columns:')
    for (const col of tbl.columns) {
      const sensitiveTag = col.isPiiSensitive ? 'PII' : findSensitiveTag(col.tags)
      const flags: string[] = []
      if (col.isPrimaryKey) flags.push('PK')
      if (col.isForeignKey) {
        flags.push(col.foreignKeyTarget ? `FK->${col.foreignKeyTarget}` : 'FK')
      }
      if (col.tags.length > 0) {
        flags.push(`tags=[${col.tags.map((t) => t.tagFQN).join(', ')}]`)
      }
      const sampleStr = sensitiveTag
        ? 'samples=[PII_REDACTED]'
        : col.sampleValues.length > 0
          ? `enum_samples=[${col.sampleValues.slice(0, 10).join(', ')}]`
          : ''
      lines.push(
        `  - ${col.name} (${col.dataType})${flags.length ? ` [${flags.join('; ')}]` : ''}${col.description ? `: ${col.description}` : ''}${sampleStr ? ` ${sampleStr}` : ''}`,
      )
    }

    const sqlEdges = [...tbl.upstreamLineage, ...tbl.downstreamLineage].filter((e) =>
      Boolean(e.sqlQuery),
    )
    if (sqlEdges.length > 0) {
      lines.push('Lineage SQL clues:')
      for (const edge of sqlEdges.slice(0, 4)) {
        lines.push(`  - ${edge.fromEntityName} -> ${edge.toEntityName}: ${edge.sqlQuery}`)
      }
    }
    sections.push(lines.join('\n'))
  }
  return sections.join('\n\n')
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim()
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed
  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('LLM output did not contain a valid JSON object.')
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>
}

function shortColumnName(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const parts = s.split('.').filter(Boolean)
  return parts[parts.length - 1] ?? s
}

function repairPropertyBinding(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const mode = rec.mode === 'expression' ? 'expression' : 'column'
  const columnName = shortColumnName(rec.columnName ?? rec.column)
  return propertyBindingSchema.parse({
    mode,
    tableFqn: String(rec.tableFqn ?? rec.table ?? '').trim(),
    columnName,
    sqlExpression: String(rec.sqlExpression ?? rec.expression ?? '').trim(),
  })
}

function repairObjectBinding(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const rawExts = Array.isArray(rec.extensionTables) ? rec.extensionTables : []
  const extensionTables = rawExts
    .map((ext, idx) => {
      // Ignore plain string table FQNs (e.g. lineage/ODS source tables) that lack join column metadata
      if (!ext || typeof ext !== 'object') return null
      const e = ext as Record<string, unknown>
      const tableFqn = String(e.tableFqn ?? e.fqn ?? '').trim()
      const primaryColumn = shortColumnName(e.primaryColumn ?? e.sourceColumn)
      const extensionColumn = shortColumnName(e.extensionColumn ?? e.targetColumn)
      if (!tableFqn || !primaryColumn || !extensionColumn) return null
      return {
        id: String(e.id ?? `ext_${idx + 1}`),
        tableFqn,
        alias: String(e.alias ?? `ext_${idx + 1}`).trim(),
        joinType: String(e.joinType ?? 'LEFT').toUpperCase() === 'INNER' ? 'INNER' : 'LEFT',
        primaryColumn,
        extensionColumn,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  return objectTypeBindingSchema.parse({
    primaryTableFqn: String(rec.primaryTableFqn ?? rec.tableFqn ?? '').trim(),
    rowFilterSql: String(rec.rowFilterSql ?? '').trim(),
    extensionTables,
  })
}

function repairLinkBinding(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const mode = rec.mode === 'bridge_table' ? 'bridge_table' : 'foreign_key'
  const rawJoins = Array.isArray(rec.joinColumns) ? rec.joinColumns : []
  const joinColumns = rawJoins
    .filter((j): j is Record<string, unknown> => typeof j === 'object' && j !== null)
    .map((j) => ({
      sourceColumn: shortColumnName(j.sourceColumn ?? j.fromColumn ?? j.source),
      targetColumn: shortColumnName(j.targetColumn ?? j.toColumn ?? j.target),
    }))
    .filter((j) => Boolean(j.sourceColumn && j.targetColumn))

  return linkTypeBindingSchema.parse({
    mode,
    joinColumns,
    bridgeTableFqn: String(rec.bridgeTableFqn ?? '').trim(),
    sourceKeyColumn: shortColumnName(rec.sourceKeyColumn),
    bridgeSourceColumn: shortColumnName(rec.bridgeSourceColumn),
    bridgeTargetColumn: shortColumnName(rec.bridgeTargetColumn),
    targetKeyColumn: shortColumnName(rec.targetKeyColumn),
  })
}

function repairEnumDescriptions(rawDescriptions: unknown, rawValues: unknown) {
  const result: Array<{ value: string; description: string }> = []
  if (Array.isArray(rawDescriptions)) {
    for (const item of rawDescriptions) {
      if (typeof item === 'string' && item.trim()) {
        result.push({ value: item.trim(), description: '' })
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>
        const value = String(rec.value ?? rec.code ?? '').trim()
        if (value) {
          result.push({ value, description: String(rec.description ?? rec.label ?? '') })
        }
      }
    }
  }
  if (result.length === 0 && Array.isArray(rawValues)) {
    for (const v of rawValues) {
      const value = String(v ?? '').trim()
      if (value) result.push({ value, description: '' })
    }
  }
  return result
}

function repairObjectSpec(raw: Record<string, unknown>, idx: number): Record<string, unknown> {
  const displayName = String(raw.displayName ?? raw.name ?? raw.apiName ?? `Object ${idx + 1}`).trim()
  const apiName = String(raw.apiName ?? toApiName(displayName)).trim()
  const id = String(raw.id ?? slugId('obj', apiName))

  const rawProps = Array.isArray(raw.properties) ? raw.properties : []
  const properties = rawProps.map((p, pIdx) => {
    const rec = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>
    const pDisplay = String(rec.displayName ?? rec.name ?? rec.apiName ?? `Property ${pIdx + 1}`).trim()
    const pApi = String(rec.apiName ?? toApiName(pDisplay)).trim()
    return propertySpecSchema.parse({
      id: String(rec.id ?? slugId('prop', `${apiName}_${pApi}`)),
      apiName: pApi,
      displayName: pDisplay,
      dataType: String(rec.dataType ?? 'STRING').toUpperCase(),
      description: String(rec.description ?? ''),
      isPrimaryKey: Boolean(rec.isPrimaryKey),
      isTitle: Boolean(rec.isTitle),
      synonyms: Array.isArray(rec.synonyms) ? rec.synonyms.map(String) : [],
      enumDescriptions: repairEnumDescriptions(rec.enumDescriptions, rec.enumValues),
      binding: repairPropertyBinding(rec.binding),
    })
  })

  return objectTypeSpecSchema.parse({
    id,
    apiName,
    displayName,
    description: String(raw.description ?? ''),
    synonyms: Array.isArray(raw.synonyms) ? raw.synonyms.map(String) : [],
    properties,
    binding: repairObjectBinding(raw.binding),
    position: raw.position ?? { x: 80 + (idx % 3) * 320, y: 80 + Math.floor(idx / 3) * 230 },
  })
}

/**
 * Parses and repairs raw LLM output into a validated OntologyProposalBatch with before/after diffs.
 */
export function parseAndRepairProposalBatch(
  rawText: string,
  workspaceId: string,
  currentDraft: OntologyDraft,
  source: OntologyProposalBatch['source'] = 'initial_draft',
): OntologyProposalBatch {
  const parsed = extractJsonObject(rawText)
  const summary = String(parsed.summary ?? 'AI generated ontology & binding proposal.')
  const items: ProposalItem[] = []
  let seq = 0

  // Format A: Explicit `items` array of patch operations
  if (Array.isArray(parsed.items)) {
    for (const rawItem of parsed.items) {
      if (typeof rawItem !== 'object' || rawItem === null) continue
      const rec = rawItem as Record<string, unknown>
      const entityType = String(rec.entityType ?? 'object') as ProposalItem['entityType']
      const changeType = String(rec.changeType ?? 'add') as ProposalItem['changeType']
      let after = (rec.after as Record<string, unknown> | null) ?? null
      let before = (rec.before as Record<string, unknown> | null) ?? null
      let targetId = String(rec.targetId ?? '')

      if (entityType === 'object' && after && changeType !== 'delete') {
        after = repairObjectSpec(after, seq)
        targetId = targetId || String(after.id)
        if (!before) {
          const existing = currentDraft.objects.find(
            (o) => o.id === targetId || o.apiName === after!.apiName,
          )
          if (existing) {
            before = existing as unknown as Record<string, unknown>
            targetId = existing.id
            after.id = existing.id
          }
        }
      } else if (entityType === 'link' && after && changeType !== 'delete') {
        const display = String(after.displayName ?? after.apiName ?? `Link ${seq + 1}`)
        const api = String(after.apiName ?? toApiName(display))
        after = linkTypeSpecSchema.parse({
          ...after,
          id: String(after.id ?? targetId ?? slugId('lnk', api)),
          apiName: api,
          displayName: display,
          binding: repairLinkBinding(after.binding),
        }) as unknown as Record<string, unknown>
        targetId = String(after.id)
      } else if (entityType === 'metric' && after && changeType !== 'delete') {
        const display = String(after.displayName ?? after.apiName ?? `Metric ${seq + 1}`)
        const api = String(after.apiName ?? toApiName(display))
        after = metricSpecSchema.parse({
          ...after,
          id: String(after.id ?? targetId ?? slugId('met', api)),
          apiName: api,
          displayName: display,
        }) as unknown as Record<string, unknown>
        targetId = String(after.id)
      } else if (entityType === 'businessFilter' && after && changeType !== 'delete') {
        const display = String(after.displayName ?? after.apiName ?? `Filter ${seq + 1}`)
        const api = String(after.apiName ?? toApiName(display))
        after = businessFilterSpecSchema.parse({
          ...after,
          id: String(after.id ?? targetId ?? slugId('flt', api)),
          apiName: api,
          displayName: display,
        }) as unknown as Record<string, unknown>
        targetId = String(after.id)
      } else if (entityType === 'property' && after && changeType !== 'delete') {
        const display = String(after.displayName ?? after.apiName ?? `Property ${seq + 1}`)
        const api = String(after.apiName ?? toApiName(display))
        after = propertySpecSchema.parse({
          ...after,
          id: String(after.id ?? targetId ?? slugId('prop', api)),
          apiName: api,
          displayName: display,
        }) as unknown as Record<string, unknown>
        targetId = String(after.id)
      }

      targetId = targetId || `target_${++seq}`
      items.push({
        id: String(rec.id ?? `pit_${++seq}_${crypto.randomUUID().slice(0, 5)}`),
        entityType,
        changeType: before && changeType === 'add' ? 'modify' : changeType,
        targetId,
        parentObjectId: rec.parentObjectId ? String(rec.parentObjectId) : null,
        bindingTargetKind: rec.bindingTargetKind as ProposalItem['bindingTargetKind'],
        title: String(rec.title ?? (after?.displayName as string | undefined) ?? targetId),
        rationale: String(rec.rationale ?? ''),
        before,
        after,
        status: 'pending',
      })
    }
  } else {
    // Format B: Full candidate draft { objects, links, metrics, businessFilters } -> auto-diff into ProposalItems
    const rawObjects = Array.isArray(parsed.objects) ? parsed.objects : []
    const objectIdByApi = new Map<string, string>(
      currentDraft.objects.map((o) => [o.apiName.toLowerCase(), o.id]),
    )

    rawObjects.forEach((rawObj, idx) => {
      if (typeof rawObj !== 'object' || rawObj === null) return
      const repaired = repairObjectSpec(rawObj as Record<string, unknown>, idx)
      const existing = currentDraft.objects.find(
        (o) => o.id === repaired.id || o.apiName.toLowerCase() === String(repaired.apiName).toLowerCase(),
      )
      if (existing) {
        repaired.id = existing.id
      }
      objectIdByApi.set(String(repaired.apiName).toLowerCase(), String(repaired.id))
      items.push({
        id: `pit_obj_${++seq}_${crypto.randomUUID().slice(0, 4)}`,
        entityType: 'object',
        changeType: existing ? 'modify' : 'add',
        targetId: String(repaired.id),
        parentObjectId: null,
        title: `${existing ? 'Update' : 'Add'} Object: ${String(repaired.displayName)}`,
        rationale: String((rawObj as Record<string, unknown>).rationale ?? 'Inferred from OpenMetadata table schema'),
        before: existing ? (existing as unknown as Record<string, unknown>) : null,
        after: repaired,
        status: 'pending',
      })
    })

    const resolveObjRef = (ref: unknown): string => {
      const s = String(ref ?? '').trim()
      return objectIdByApi.get(s.toLowerCase()) ?? s
    }

    const rawLinks = Array.isArray(parsed.links) ? parsed.links : []
    rawLinks.forEach((rawLink) => {
      if (typeof rawLink !== 'object' || rawLink === null) return
      const rec = rawLink as Record<string, unknown>
      const display = String(rec.displayName ?? rec.name ?? rec.apiName ?? `Link ${seq + 1}`).trim()
      const api = String(rec.apiName ?? toApiName(display)).trim()
      const repairedLink = linkTypeSpecSchema.parse({
        id: String(rec.id ?? slugId('lnk', api)),
        apiName: api,
        displayName: display,
        sourceObjectId: resolveObjRef(rec.sourceObjectId ?? rec.source),
        targetObjectId: resolveObjRef(rec.targetObjectId ?? rec.target),
        direction: rec.direction === 'bidirectional' ? 'bidirectional' : 'directed',
        cardinality: ['1:1', '1:N', 'M:N'].includes(String(rec.cardinality))
          ? rec.cardinality
          : '1:N',
        description: String(rec.description ?? ''),
        binding: repairLinkBinding(rec.binding),
      })
      const existing = currentDraft.links.find(
        (l) => l.id === repairedLink.id || l.apiName.toLowerCase() === repairedLink.apiName.toLowerCase(),
      )
      if (existing) repairedLink.id = existing.id
      items.push({
        id: `pit_lnk_${++seq}_${crypto.randomUUID().slice(0, 4)}`,
        entityType: 'link',
        changeType: existing ? 'modify' : 'add',
        targetId: repairedLink.id,
        parentObjectId: null,
        title: `${existing ? 'Update' : 'Add'} Link: ${repairedLink.displayName}`,
        rationale: String(rec.rationale ?? 'Inferred from foreign key / lineage join'),
        before: existing ? (existing as unknown as Record<string, unknown>) : null,
        after: repairedLink as unknown as Record<string, unknown>,
        status: 'pending',
      })
    })

    const rawMetrics = Array.isArray(parsed.metrics) ? parsed.metrics : []
    rawMetrics.forEach((rawM) => {
      if (typeof rawM !== 'object' || rawM === null) return
      const rec = rawM as Record<string, unknown>
      const display = String(rec.displayName ?? rec.name ?? rec.apiName ?? `Metric ${seq + 1}`).trim()
      const api = String(rec.apiName ?? toApiName(display)).trim()
      const repairedMetric = metricSpecSchema.parse({
        id: String(rec.id ?? slugId('met', api)),
        apiName: api,
        displayName: display,
        description: String(rec.description ?? ''),
        unit: String(rec.unit ?? ''),
        granularity: String(rec.granularity ?? ''),
        sqlExpression: String(rec.sqlExpression ?? ''),
        objectTypeId: rec.objectTypeId ? resolveObjRef(rec.objectTypeId) : null,
        sourceTableFqns: Array.isArray(rec.sourceTableFqns) ? rec.sourceTableFqns.map(String) : [],
        sourceColumnFqns: Array.isArray(rec.sourceColumnFqns) ? rec.sourceColumnFqns.map(String) : [],
      })
      const existing = currentDraft.metrics.find(
        (m) => m.id === repairedMetric.id || m.apiName.toLowerCase() === repairedMetric.apiName.toLowerCase(),
      )
      if (existing) repairedMetric.id = existing.id
      items.push({
        id: `pit_met_${++seq}_${crypto.randomUUID().slice(0, 4)}`,
        entityType: 'metric',
        changeType: existing ? 'modify' : 'add',
        targetId: repairedMetric.id,
        parentObjectId: null,
        title: `${existing ? 'Update' : 'Add'} Metric: ${repairedMetric.displayName}`,
        rationale: String(rec.rationale ?? 'Inferred business KPI'),
        before: existing ? (existing as unknown as Record<string, unknown>) : null,
        after: repairedMetric as unknown as Record<string, unknown>,
        status: 'pending',
      })
    })

    const rawFilters = Array.isArray(parsed.businessFilters) ? parsed.businessFilters : []
    rawFilters.forEach((rawF) => {
      if (typeof rawF !== 'object' || rawF === null) return
      const rec = rawF as Record<string, unknown>
      const display = String(rec.displayName ?? rec.name ?? rec.apiName ?? `Filter ${seq + 1}`).trim()
      const api = String(rec.apiName ?? toApiName(display)).trim()
      const repairedFilter = businessFilterSpecSchema.parse({
        id: String(rec.id ?? slugId('flt', api)),
        apiName: api,
        displayName: display,
        objectTypeId: resolveObjRef(rec.objectTypeId ?? rec.object),
        description: String(rec.description ?? ''),
        whereSql: String(rec.whereSql ?? ''),
        sourceTableFqns: Array.isArray(rec.sourceTableFqns) ? rec.sourceTableFqns.map(String) : [],
        sourceColumnFqns: Array.isArray(rec.sourceColumnFqns) ? rec.sourceColumnFqns.map(String) : [],
      })
      const existing = currentDraft.businessFilters.find(
        (f) => f.id === repairedFilter.id || f.apiName.toLowerCase() === repairedFilter.apiName.toLowerCase(),
      )
      if (existing) repairedFilter.id = existing.id
      items.push({
        id: `pit_flt_${++seq}_${crypto.randomUUID().slice(0, 4)}`,
        entityType: 'businessFilter',
        changeType: existing ? 'modify' : 'add',
        targetId: repairedFilter.id,
        parentObjectId: null,
        title: `${existing ? 'Update' : 'Add'} Filter: ${repairedFilter.displayName}`,
        rationale: String(rec.rationale ?? 'Inferred from low-cardinality enum values'),
        before: existing ? (existing as unknown as Record<string, unknown>) : null,
        after: repairedFilter as unknown as Record<string, unknown>,
        status: 'pending',
      })
    })
  }

  return ontologyProposalBatchSchema.parse({
    id: `prop_batch_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId,
    source,
    summary,
    createdAt: new Date().toISOString(),
    items,
  })
}

export class ProposalService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly workspaces: OntologyWorkspaceService,
    private readonly omSettings: OpenMetadataSettingsService,
    private readonly dataAgent: DataAgentService,
  ) {}

  async getPendingProposal(workspaceId: string): Promise<OntologyProposalBatch | null> {
    await this.workspaces.getWorkspace(workspaceId)
    const row = await this.db.queryOne<{ pending_proposal_json: string | null }>(
      'SELECT pending_proposal_json FROM ontology_workspaces WHERE id = $1',
      [workspaceId],
    )
    if (!row?.pending_proposal_json) return null
    return ontologyProposalBatchSchema.parse(JSON.parse(row.pending_proposal_json))
  }

  async saveProposalBatch(
    workspaceId: string,
    batch: OntologyProposalBatch | null,
  ): Promise<OntologyProposalBatch | null> {
    const hasPending = batch ? batch.items.some((i) => i.status === 'pending') : false
    const stored = hasPending && batch ? JSON.stringify(batch) : null
    await this.db.execute(
      'UPDATE ontology_workspaces SET pending_proposal_json = $1, updated_at = $2 WHERE id = $3',
      [stored, new Date().toISOString(), workspaceId],
    )
    return hasPending ? batch : null
  }

  async generateInitialDraft(
    workspaceId: string,
    options: {
      tableFqns?: string[]
      instruction?: string
      source?: OntologyProposalBatch['source']
      onEvent?: (event: CopilotStreamEvent) => void
      signal?: AbortSignal
    } = {},
  ): Promise<{
    batch: OntologyProposalBatch
    assembledPrompt: string
    toolEvents: CopilotToolEvent[]
    assistantSummary: string
  }> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const targetFqns =
      options.tableFqns && options.tableFqns.length > 0
        ? options.tableFqns
        : workspace.selectedTables

    if (targetFqns.length === 0) {
      const err = new Error(
        'Select at least one OpenMetadata table in the workspace Catalog Scope before running Schema Inferring.',
      ) as Error & { statusCode?: number }
      err.statusCode = 400
      throw err
    }

    if (targetFqns.length > 25) {
      const err = new Error(
        `Direct initial drafting supports at most 25 tables (${targetFqns.length} selected). Use Clustered Copilot Drafting to group tables into sub-themes first.`,
      ) as Error & { statusCode?: number }
      err.statusCode = 400
      throw err
    }

    const client = await this.omSettings.getClient()
    const tableDetails = await Promise.all(targetFqns.map((fqn) => client.getTableDetail(fqn)))
    const catalogContext = assembleCatalogPromptContext(tableDetails)
    const skillsPrompt = formatWorkspaceSkillsPromptSection(workspace.skills)
    const skillsContext = buildWorkspaceSkillsContext(workspace.name, workspace.skills)

    const agentPrompt = [
      '[MODE: INITIAL_DRAFT]',
      'Analyze the provided OpenMetadata physical catalog schemas (tables, columns, PK/FK constraints, lineage SQL, tags, and PII-safe enum values) and produce a structured v1 Ontology + Physical Binding proposal.',
      'Call `steward-console__emit_modeling_proposal` (or return strict JSON with shape { "summary", "objects", "links", "metrics", "businessFilters" }).',
      'Include physical table/column bindings on every Object, Property, Link, Metric, and BusinessFilter. Never invent columns that do not exist.',
      '',
      `Workspace: ${workspace.name}${workspace.description ? ` — ${workspace.description}` : ''}`,
      skillsPrompt ? `\n${skillsPrompt}\n` : '',
      options.instruction ? `Additional guidance: ${options.instruction}` : '',
      'Current Draft JSON:',
      JSON.stringify(workspace.draft),
      '',
      'Selected OpenMetadata Catalog Metadata:',
      catalogContext,
    ]
      .filter(Boolean)
      .join('\n')

    const runResult = await this.dataAgent.runAgentStream({
      threadId: `steward-draft-${workspaceId}-${crypto.randomUUID().slice(0, 8)}`,
      message: agentPrompt,
      context: skillsContext,
      onEvent: options.onEvent,
      signal: options.signal,
    })

    const proposalSourceText = runResult.proposalPayload
      ? JSON.stringify(runResult.proposalPayload)
      : runResult.finalText

    const batch = parseAndRepairProposalBatch(
      proposalSourceText,
      workspaceId,
      workspace.draft,
      options.source ?? 'initial_draft',
    )
    await this.saveProposalBatch(workspaceId, batch)

    return {
      batch,
      assembledPrompt: agentPrompt,
      toolEvents: runResult.toolEvents,
      assistantSummary: runResult.finalText,
    }
  }

  async editProposalItem(
    workspaceId: string,
    itemId: string,
    nextAfter: Record<string, unknown>,
  ): Promise<OntologyProposalBatch> {
    const batch = await this.getPendingProposal(workspaceId)
    if (!batch) {
      const err = new Error('No pending proposal batch found.') as Error & { statusCode?: number }
      err.statusCode = 404
      throw err
    }
    const item = batch.items.find((i) => i.id === itemId && i.status === 'pending')
    if (!item) {
      const err = new Error(`Pending proposal item "${itemId}" not found.`) as Error & {
        statusCode?: number
      }
      err.statusCode = 404
      throw err
    }

    // Validate edited payload against entity schema
    let validated: Record<string, unknown> = nextAfter
    if (item.entityType === 'object') validated = objectTypeSpecSchema.parse(nextAfter)
    else if (item.entityType === 'property') validated = propertySpecSchema.parse(nextAfter)
    else if (item.entityType === 'link') validated = linkTypeSpecSchema.parse(nextAfter)
    else if (item.entityType === 'metric') validated = metricSpecSchema.parse(nextAfter)
    else if (item.entityType === 'businessFilter') validated = businessFilterSpecSchema.parse(nextAfter)
    else if (item.entityType === 'binding') {
      const kind = item.bindingTargetKind ?? (item.parentObjectId ? 'property' : 'object')
      if (kind === 'object') validated = objectTypeBindingSchema.parse(nextAfter)
      else if (kind === 'property') validated = propertyBindingSchema.parse(nextAfter)
      else validated = linkTypeBindingSchema.parse(nextAfter)
    }

    item.after = validated
    await this.saveProposalBatch(workspaceId, batch)
    return batch
  }

  async resolveItem(
    workspaceId: string,
    itemId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const batch = await this.getPendingProposal(workspaceId)
    if (!batch) {
      const err = new Error('No pending proposal batch found.') as Error & { statusCode?: number }
      err.statusCode = 404
      throw err
    }

    const { draft: nextDraft, batch: nextBatch } = resolveProposalBatch(workspace.draft, batch, {
      scope: 'single',
      itemId,
      action,
    })

    const savedProposal = await this.saveProposalBatch(workspaceId, nextBatch)
    const updatedWorkspace =
      action === 'accept'
        ? await this.workspaces.saveDraft(workspaceId, nextDraft)
        : await this.workspaces.getWorkspace(workspaceId)

    return { workspace: updatedWorkspace, proposal: savedProposal }
  }

  async resolveAll(
    workspaceId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const batch = await this.getPendingProposal(workspaceId)
    if (!batch) {
      const err = new Error('No pending proposal batch found.') as Error & { statusCode?: number }
      err.statusCode = 404
      throw err
    }

    const { draft: nextDraft, batch: nextBatch } = resolveProposalBatch(workspace.draft, batch, {
      scope: 'all',
      action,
    })

    const savedProposal = await this.saveProposalBatch(workspaceId, nextBatch)
    const updatedWorkspace =
      action === 'accept'
        ? await this.workspaces.saveDraft(workspaceId, nextDraft)
        : await this.workspaces.getWorkspace(workspaceId)

    return { workspace: updatedWorkspace, proposal: savedProposal }
  }
}
