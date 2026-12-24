import { describe, expect, it } from 'vitest'
import {
  CUSTOM_OPTION_ID,
  CUSTOM_OPTION_LABEL,
  copilotStreamEventSchema,
  copilotTurnResponseSchema,
  ontologyWorkspaceDetailSchema,
  type CopilotStreamEvent,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import { createMockDataAgentFetch } from './mockDataAgent.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

function parseSseEvents(rawBody: string): CopilotStreamEvent[] {
  return rawBody
    .replace(/\r\n/g, '\n')
    .split('\n\n')
    .map((block) =>
      block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n')
        .trim(),
    )
    .filter(Boolean)
    .map((raw) => copilotStreamEventSchema.parse(JSON.parse(raw)))
}

describe('AI Modeling Copilot via DataAgent: SSE streaming, multiple-choice cards, manual Draft edit sync, and >25 table clustering', () => {
  it('streams tool/subagent progress over SSE, submits multiple-choice answers (including Other: Custom specification), syncs manual Draft edits into DataAgent context, and clusters >25 tables', async () => {
    const omState = createDefaultMockOmState()
    // Seed 28 tables across 2 domains/schemas so >25 triggers thematic clustering
    for (let i = 1; i <= 14; i++) {
      omState.tables.push({
        id: `tbl-lending-${i}`,
        name: `lending_fact_${i}`,
        fullyQualifiedName: `prod_pg.core_bank.lending.lending_fact_${i}`,
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'lending', fullyQualifiedName: 'prod_pg.core_bank.lending' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        columns: [{ name: 'id', dataType: 'VARCHAR', constraint: 'PRIMARY_KEY' }],
      })
    }
    for (let i = 1; i <= 14; i++) {
      omState.tables.push({
        id: `tbl-crm-${i}`,
        name: `crm_dim_${i}`,
        fullyQualifiedName: `prod_pg.core_bank.crm.crm_dim_${i}`,
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'crm', fullyQualifiedName: 'prod_pg.core_bank.crm' },
        domain: { name: 'Customer', fullyQualifiedName: 'Customer' },
        columns: [{ name: 'id', dataType: 'VARCHAR', constraint: 'PRIMARY_KEY' }],
      })
    }

    const capturedPrompts: string[] = []
    const mockDataAgentFetch = createMockDataAgentFetch({
      onRun(req, callIndex) {
        const promptText = req.messages.map((m) => m.content).join('\n')
        capturedPrompts.push(promptText)

        if (callIndex === 1) {
          // Cluster draft response via emit_modeling_proposal tool
          return [
            { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
            {
              type: 'TOOL_CALL_START',
              toolCallId: 'tc_cluster_1',
              toolCallName: 'steward-console__emit_modeling_proposal',
            },
            {
              type: 'TOOL_CALL_RESULT',
              toolCallId: 'tc_cluster_1',
              content: JSON.stringify({
                kind: 'steward.modeling_proposal',
                proposal: {
                  summary: 'Drafted Lending cluster entities',
                  objects: [
                    {
                      id: 'obj_loan',
                      apiName: 'loan',
                      displayName: 'Loan',
                      description: 'Loan contract',
                      binding: {
                        primaryTableFqn: 'prod_pg.core_bank.lending.loans',
                        rowFilterSql: '',
                        extensionTables: [],
                      },
                      properties: [
                        {
                          id: 'p_loan_id',
                          apiName: 'loan_id',
                          displayName: 'Loan ID',
                          dataType: 'STRING',
                          isPrimaryKey: true,
                          isTitle: true,
                        },
                      ],
                    },
                  ],
                  links: [],
                },
              }),
            },
            { type: 'TEXT_MESSAGE_CONTENT', delta: 'Cluster draft generated.' },
            {
              type: 'RUN_FINISHED',
              threadId: req.threadId,
              runId: req.runId,
              metadata: { status: 'completed', durationMs: 30 },
            },
          ]
        }

        if (callIndex === 2) {
          // Copilot explores via subagent and emits disambiguation questions via ask_modeling_questions
          return [
            { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
            {
              type: 'SUBAGENT_STARTED',
              subagentRunId: 'sub_om_1',
              subagentName: 'om-catalog-explorer',
            },
            {
              type: 'SUBAGENT_FINISHED',
              subagentRunId: 'sub_om_1',
              subagentName: 'om-catalog-explorer',
              summary: 'Inspected lending.loans status values',
            },
            {
              type: 'TOOL_CALL_START',
              toolCallId: 'tc_q_1',
              toolCallName: 'steward-console__ask_modeling_questions',
            },
            {
              type: 'TOOL_CALL_RESULT',
              toolCallId: 'tc_q_1',
              content: JSON.stringify({
                kind: 'steward.modeling_questions',
                questions: [
                  {
                    id: 'q_overdue',
                    prompt: 'Select the business rule for defining "Overdue Loan":',
                    multiSelect: false,
                    category: 'rule',
                    options: [
                      { id: 'opt_30', label: 'overdue_days > 30', recommended: true },
                      { id: 'opt_90', label: 'overdue_days > 90', recommended: false },
                    ],
                  },
                ],
              }),
            },
            {
              type: 'TEXT_MESSAGE_CONTENT',
              delta: 'How should we define ',
            },
            {
              type: 'TEXT_MESSAGE_CONTENT',
              delta: 'the Overdue Loan business segment?',
            },
            {
              type: 'MESSAGES_SNAPSHOT',
              messages: [
                {
                  id: 'a2',
                  role: 'assistant',
                  content: 'How should we define the Overdue Loan business segment?',
                },
              ],
            },
            {
              type: 'RUN_FINISHED',
              threadId: req.threadId,
              runId: req.runId,
              metadata: { status: 'completed', durationMs: 55 },
            },
          ]
        }

        // Call 3: User submitted custom free-text option + manual Draft edit!
        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_prop_3',
            toolCallName: 'steward-console__emit_modeling_proposal',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_prop_3',
            content: JSON.stringify({
              kind: 'steward.modeling_proposal',
              proposal: {
                summary: 'Added Overdue Loans filter from custom answer',
                businessFilters: [
                  {
                    id: 'flt_custom_overdue',
                    apiName: 'overdue_15d',
                    displayName: 'Overdue 15+ Days',
                    objectTypeId: 'obj_loan',
                    whereSql: 'overdue_days > 15',
                    sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
                    sourceColumnFqns: ['prod_pg.core_bank.lending.loans.overdue_days'],
                  },
                ],
              },
            }),
          },
          {
            type: 'TEXT_MESSAGE_CONTENT',
            delta: 'Created custom Overdue Loan filter matching overdue_days > 15.',
          },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 41 },
          },
        ]
      },
    })

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
      dataAgentFetch: mockDataAgentFetch,
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })
    await app.inject({
      method: 'PUT',
      url: '/api/dataagent/config',
      payload: { baseUrl: 'http://127.0.0.1:8790' },
    })

    const ws = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Enterprise Banking' },
        })
      ).json(),
    )

    // Attach 28 tables (>25 threshold)
    const twentyEightTables = omState.tables.slice(0, 28).map((t) => t.fullyQualifiedName)
    await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws.id}`,
      payload: { selectedTables: twentyEightTables },
    })

    // Turn 1: Trigger initial draft on >25 tables -> automatic clustering + multiple-choice card!
    const t1Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/copilot/turns`,
      payload: { triggerInitialDraft: true },
    })
    expect(t1Res.statusCode).toBe(200)
    const t1 = copilotTurnResponseSchema.parse(t1Res.json())
    expect(t1.clustered).toBe(true)
    expect(t1.session.clusters.length).toBeGreaterThanOrEqual(2)
    const clusterCard = t1.session.messages[0].questions[0]
    expect(clusterCard.category).toBe('cluster_selection')
    expect(clusterCard.options[clusterCard.options.length - 1].id).toBe(CUSTOM_OPTION_ID)
    expect(clusterCard.options[clusterCard.options.length - 1].label).toBe(CUSTOM_OPTION_LABEL)

    // Turn 2: Pick cluster_1 to draft incrementally
    const t2Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/copilot/turns`,
      payload: {
        answers: [{ questionId: clusterCard.id, selectedOptionIds: ['cluster_1'], customText: '' }],
      },
    })
    const t2 = copilotTurnResponseSchema.parse(t2Res.json())
    expect(t2.proposal).not.toBeNull()
    expect(t2.proposal!.items).toHaveLength(1)
    expect(t2.session.clusters.find((c) => c.id === 'cluster_1')!.drafted).toBe(true)

    // Accept the Loan proposal, then manually edit its displayName directly in Draft!
    await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/proposals/resolve-all`,
      payload: { action: 'accept' },
    })
    const currentWs = ontologyWorkspaceDetailSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}` })).json(),
    )
    currentWs.draft.objects[0].displayName = 'Manual Renamed Loan'
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: currentWs.draft,
    })

    // Turn 3: Stream Copilot turn via SSE -> verifies real-time events, toolEvents, manual Draft edit sync, and question cards!
    const t3StreamRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/copilot/turns/stream`,
      payload: { message: 'Add an overdue business filter' },
    })
    expect(t3StreamRes.statusCode).toBe(200)
    expect(t3StreamRes.headers['content-type']).toContain('text/event-stream')
    const streamEvents = parseSseEvents(t3StreamRes.body)
    expect(streamEvents.some((e) => e.type === 'subagent_start' && e.name === 'om-catalog-explorer')).toBe(true)
    expect(streamEvents.some((e) => e.type === 'tool_start' && e.name === 'ask_modeling_questions')).toBe(true)
    expect(streamEvents.some((e) => e.type === 'text_delta')).toBe(true)

    const doneEvent = streamEvents.find((e) => e.type === 'turn_completed')
    expect(doneEvent).toBeDefined()
    if (doneEvent?.type !== 'turn_completed') throw new Error('Expected turn_completed event')
    const t3 = doneEvent.response

    expect(capturedPrompts[1]).toContain('Manual Renamed Loan')
    const lastAssistantMsg = t3.session.messages[t3.session.messages.length - 1]
    expect(lastAssistantMsg.toolEvents.length).toBeGreaterThanOrEqual(2)
    const ruleQ = lastAssistantMsg.questions[0]
    expect(ruleQ.options[ruleQ.options.length - 1].label).toBe(CUSTOM_OPTION_LABEL)

    // Turn 4: Submit custom free-text fallback (`Other: Custom specification`)
    const t4Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/copilot/turns`,
      payload: {
        answers: [
          {
            questionId: ruleQ.id,
            selectedOptionIds: [CUSTOM_OPTION_ID],
            customText: 'overdue_days > 15 per risk committee policy',
          },
        ],
      },
    })
    const t4 = copilotTurnResponseSchema.parse(t4Res.json())
    expect(capturedPrompts[2]).toContain('overdue_days > 15 per risk committee policy')
    expect(t4.proposal).not.toBeNull()
    expect(t4.proposal!.items.some((i) => i.entityType === 'businessFilter')).toBe(true)

    await app.close()
    await db.close()
  })

  it('streams SSE over real HTTP TCP without premature request.raw close abort', async () => {
    const omState = createDefaultMockOmState()
    const mockDataAgentFetch = createMockDataAgentFetch({
      onRun(req) {
        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_1',
            toolCallName: 'steward-console__emit_modeling_proposal',
          },
          {
            type: 'TOOL_CALL_ARGS',
            toolCallId: 'tc_1',
            delta: '{"summary":"Drafted Loan"}',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_1',
            content: JSON.stringify({
              kind: 'steward.modeling_proposal',
              proposal: {
                summary: 'Drafted Loan over real HTTP SSE',
                objects: [
                  {
                    apiName: 'loan',
                    displayName: 'Loan',
                    binding: {
                      primaryTableFqn: 'prod_pg.core_bank.lending.loans',
                      rowFilterSql: '',
                      extensionTables: [],
                    },
                    properties: [],
                  },
                ],
              },
            }),
          },
          { type: 'TEXT_MESSAGE_CONTENT', delta: 'Drafted Loan successfully.' },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 25 },
          },
        ]
      },
    })

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
      dataAgentFetch: mockDataAgentFetch,
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })
    await app.inject({
      method: 'PUT',
      url: '/api/dataagent/config',
      payload: { baseUrl: 'http://127.0.0.1:8790' },
    })

    const ws = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Real HTTP SSE Workspace' },
        })
      ).json(),
    )
    await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws.id}`,
      payload: { selectedTables: ['prod_pg.core_bank.lending.loans'] },
    })

    const address = await app.listen({ host: '127.0.0.1', port: 0 })
    try {
      const response = await fetch(`${address}/api/workspaces/${ws.id}/copilot/turns/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ triggerInitialDraft: true }),
      })
      expect(response.status).toBe(200)
      const events = parseSseEvents(await response.text())
      expect(events.some((e) => e.type === 'error')).toBe(false)
      expect(events.some((e) => e.type === 'tool_progress')).toBe(true)
      const done = events.find((e) => e.type === 'turn_completed')
      expect(done).toBeDefined()
      if (done?.type !== 'turn_completed') throw new Error('Missing turn_completed')
      expect(done.response.proposal?.items).toHaveLength(1)
    } finally {
      await app.close()
      await db.close()
    }
  })

  it('loads only enabled skills of the active workspace into prompt and DataAgent context across initial draft and copilot modeling turns', async () => {
    const omState = createDefaultMockOmState()
    const capturedRequests: Array<{
      prompt: string
      context: Array<{ description: string; value: string }>
    }> = []

    const mockDataAgentFetch = createMockDataAgentFetch({
      onRun(req) {
        capturedRequests.push({
          prompt: req.messages.map((m) => m.content).join('\n'),
          context: req.context ?? [],
        })
        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_skill_1',
            toolCallName: 'steward-console__emit_modeling_proposal',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_skill_1',
            content: JSON.stringify({
              kind: 'steward.modeling_proposal',
              proposal: {
                summary: 'Applied workspace skill conventions',
                objects: [
                  {
                    apiName: 'loan_contract',
                    displayName: 'Loan Contract',
                    binding: {
                      primaryTableFqn: 'prod_pg.core_bank.lending.loans',
                      rowFilterSql: '',
                      extensionTables: [],
                    },
                    properties: [],
                  },
                ],
              },
            }),
          },
          { type: 'TEXT_MESSAGE_CONTENT', delta: 'Modeled according to workspace skill.' },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 20 },
          },
        ]
      },
    })

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
      dataAgentFetch: mockDataAgentFetch,
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })
    await app.inject({
      method: 'PUT',
      url: '/api/dataagent/config',
      payload: { baseUrl: 'http://127.0.0.1:8790' },
    })

    const wsA = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Lending Workspace A' },
        })
      ).json(),
    )
    const wsB = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Payments Workspace B' },
        })
      ).json(),
    )

    await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${wsA.id}`,
      payload: { selectedTables: ['prod_pg.core_bank.lending.loans'] },
    })
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${wsA.id}/skills`,
      payload: {
        skills: [
          {
            id: 'sk_a_active',
            name: 'Lending Active Skill',
            description: 'Enforce contract naming',
            content: 'ALWAYS name loan entities as loan_contract with snake_case.',
            enabled: true,
          },
          {
            id: 'sk_a_disabled',
            name: 'Lending Disabled Skill',
            description: 'Should not load',
            content: 'DISABLED_RULE_SHOULD_NOT_APPEAR',
            enabled: false,
          },
        ],
      },
    })
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${wsB.id}/skills`,
      payload: {
        skills: [
          {
            id: 'sk_b_active',
            name: 'Payments Only Skill',
            description: 'Workspace B rule',
            content: 'WORKSPACE_B_RULE_SHOULD_NOT_LEAK',
            enabled: true,
          },
        ],
      },
    })

    // 1. Initial Draft via Copilot (<= 25 tables -> ProposalService.generateInitialDraft)
    const draftRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsA.id}/copilot/turns`,
      payload: { triggerInitialDraft: true },
    })
    expect(draftRes.statusCode).toBe(200)
    expect(capturedRequests).toHaveLength(1)
    expect(capturedRequests[0].prompt).toContain('Lending Active Skill')
    expect(capturedRequests[0].prompt).toContain('ALWAYS name loan entities as loan_contract')
    expect(capturedRequests[0].prompt).not.toContain('DISABLED_RULE_SHOULD_NOT_APPEAR')
    expect(capturedRequests[0].prompt).not.toContain('WORKSPACE_B_RULE_SHOULD_NOT_LEAK')
    expect(capturedRequests[0].context).toEqual([
      {
        description: 'Workspace "Lending Workspace A" Modeling Skill: Lending Active Skill — Enforce contract naming',
        value: 'ALWAYS name loan entities as loan_contract with snake_case.',
      },
    ])

    // 2. Interactive Copilot modeling turn
    const turnRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsA.id}/copilot/turns`,
      payload: { message: 'Refine the Loan entity properties' },
    })
    expect(turnRes.statusCode).toBe(200)
    expect(capturedRequests).toHaveLength(2)
    expect(capturedRequests[1].prompt).toContain('Lending Active Skill')
    expect(capturedRequests[1].prompt).toContain('ALWAYS name loan entities as loan_contract')
    expect(capturedRequests[1].prompt).not.toContain('DISABLED_RULE_SHOULD_NOT_APPEAR')
    expect(capturedRequests[1].prompt).not.toContain('WORKSPACE_B_RULE_SHOULD_NOT_LEAK')
    expect(capturedRequests[1].context).toEqual([
      {
        description: 'Workspace "Lending Workspace A" Modeling Skill: Lending Active Skill — Enforce contract naming',
        value: 'ALWAYS name loan entities as loan_contract with snake_case.',
      },
    ])

    await app.close()
    await db.close()
  })

  it('persists @EKB source on user message and injects Enterprise Knowledge Base search & modeling directives into DataAgent prompt and context', async () => {
    const omState = createDefaultMockOmState()
    const capturedRequests: Array<{
      prompt: string
      context: Array<{ description: string; value: string }>
    }> = []

    const mockDataAgentFetch = createMockDataAgentFetch({
      onRun(req) {
        capturedRequests.push({
          prompt: req.messages.map((m) => m.content).join('\n'),
          context: req.context ?? [],
        })
        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_ekb_1',
            toolCallName: 'ekb_search',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_ekb_1',
            content: JSON.stringify({
              documents: ['EKB-RISK-2026-02: Basel III NPL Policy'],
            }),
          },
          { type: 'TEXT_MESSAGE_CONTENT', delta: 'Retrieved EKB policy and modeled NPL filter.' },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 18 },
          },
        ]
      },
    })

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
      dataAgentFetch: mockDataAgentFetch,
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })
    await app.inject({
      method: 'PUT',
      url: '/api/dataagent/config',
      payload: { baseUrl: 'http://127.0.0.1:8790' },
    })

    const ws = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'EKB Grounded Workspace' },
        })
      ).json(),
    )

    const turnRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/copilot/turns`,
      payload: {
        message: 'Search NPL delinquency thresholds and create business filters',
        sources: ['ekb'],
      },
    })
    expect(turnRes.statusCode).toBe(200)
    const parsed = copilotTurnResponseSchema.parse(turnRes.json())
    expect(parsed.session.messages[0].sources).toEqual(['ekb'])
    expect(capturedRequests).toHaveLength(1)
    expect(capturedRequests[0].prompt).toContain('[KNOWLEDGE_SOURCE: EKB (Enterprise Knowledge Base)]')
    expect(
      capturedRequests[0].context.some((c) => c.description.includes('EKB (Enterprise Knowledge Base)')),
    ).toBe(true)

    await app.close()
    await db.close()
  })
})
