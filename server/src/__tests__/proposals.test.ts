import { describe, expect, it } from 'vitest'
import {
  dataAgentConfigResponseSchema,
  dataAgentTestResultSchema,
  ontologyProposalBatchSchema,
  ontologyWorkspaceDetailSchema,
  type ObjectTypeSpec,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import { createMockDataAgentFetch } from './mockDataAgent.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('DataAgent initial drafting, PII prompt exclusion, schema repair, and inline diff proposal reducer', () => {
  it('excludes PII sample values from DataAgent prompt, parses structured proposal tool events, and supports partial accept/reject, edit-before-accept, and bulk accept', async () => {
    const omState = createDefaultMockOmState()
    const capturedPrompts: string[] = []

    const mockDataAgentFetch = createMockDataAgentFetch({
      model: 'gpt-4o-mini',
      plugins: ['nl2sql', 'steward-console'],
      onRun(req) {
        const userText = req.messages.map((m) => m.content).join('\n')
        capturedPrompts.push(userText)

        const proposal = {
          summary:
            'Drafted Loan and Customer entities with bindings from lending.loans and crm.customers',
          objects: [
            {
              displayName: 'Loan',
              description: 'Loan contract entity',
              binding: {
                primaryTableFqn: 'prod_pg.core_bank.lending.loans',
                rowFilterSql: '',
                // Intentionally pass string table FQN to verify schema repair handles LLM output gracefully
                extensionTables: ['prod_pg.core_bank.ods.src_loans_raw'],
              },
              properties: [
                {
                  displayName: 'Loan ID',
                  apiName: 'loan_id',
                  dataType: 'STRING',
                  isPrimaryKey: true,
                  isTitle: true,
                  binding: {
                    mode: 'column',
                    tableFqn: 'prod_pg.core_bank.lending.loans',
                    columnName: 'loan_id',
                  },
                },
                {
                  displayName: 'Loan Status',
                  apiName: 'loan_status',
                  dataType: 'ENUM',
                  enumValues: ['ACTIVE', 'DELINQUENT'],
                  binding: {
                    mode: 'column',
                    tableFqn: 'prod_pg.core_bank.lending.loans',
                    columnName: 'prod_pg.core_bank.lending.loans.loan_status',
                  },
                },
              ],
            },
            {
              displayName: 'Customer',
              description: 'Borrower master record',
              binding: {
                primaryTableFqn: 'prod_pg.core_bank.crm.customers',
                rowFilterSql: '',
                extensionTables: [],
              },
              properties: [
                {
                  displayName: 'Customer ID',
                  apiName: 'customer_id',
                  dataType: 'STRING',
                  isPrimaryKey: true,
                  isTitle: true,
                  binding: {
                    mode: 'column',
                    tableFqn: 'prod_pg.core_bank.crm.customers',
                    columnName: 'customer_id',
                  },
                },
              ],
            },
          ],
          links: [
            {
              displayName: 'Borrowed By',
              source: 'loan',
              target: 'customer',
              cardinality: '1:N',
              binding: {
                mode: 'foreign_key',
                joinColumns: [
                  {
                    sourceColumn: 'prod_pg.core_bank.lending.loans.customer_id',
                    targetColumn: 'prod_pg.core_bank.crm.customers.customer_id',
                  },
                ],
              },
            },
          ],
          businessFilters: [
            {
              displayName: 'Delinquent Loans',
              object: 'loan',
              whereSql: "loan_status = 'DELINQUENT'",
              sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
              sourceColumnFqns: ['prod_pg.core_bank.lending.loans.loan_status'],
            },
          ],
        }

        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_prop_1',
            toolCallName: 'steward-console__emit_modeling_proposal',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_prop_1',
            content: JSON.stringify({ kind: 'steward.modeling_proposal', proposal }),
          },
          { type: 'TEXT_MESSAGE_CONTENT', delta: 'Drafted initial ontology proposal.' },
          {
            type: 'MESSAGES_SNAPSHOT',
            messages: [{ id: 'a1', role: 'assistant', content: 'Drafted initial ontology proposal.' }],
          },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 42 },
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

    // 1. Configure OpenMetadata + DataAgent and verify connectivity without exposing raw token
    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })

    const daSaveRes = await app.inject({
      method: 'PUT',
      url: '/api/dataagent/config',
      payload: {
        baseUrl: 'http://127.0.0.1:8790',
        authToken: 'da-super-secret-bearer-token-9876',
        timeoutMs: 120000,
      },
    })
    expect(daSaveRes.statusCode).toBe(200)
    expect(daSaveRes.body).not.toContain('da-super-secret-bearer-token-9876')
    const daCfg = dataAgentConfigResponseSchema.parse(daSaveRes.json())
    expect(daCfg.hasAuthToken).toBe(true)

    const daTestRes = await app.inject({ method: 'POST', url: '/api/dataagent/test', payload: {} })
    const testResult = dataAgentTestResultSchema.parse(daTestRes.json())
    expect(testResult.ok).toBe(true)
    expect(testResult.ready).toBe(true)
    expect(testResult.pluginInstalled).toBe(true)
    expect(testResult.model).toBe('gpt-4o-mini')

    // 2. Create workspace & select tables
    const wsRes = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'AI Draft Workspace' },
    })
    const ws = ontologyWorkspaceDetailSchema.parse(wsRes.json())
    await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws.id}`,
      payload: {
        selectedTables: [
          'prod_pg.core_bank.lending.loans',
          'prod_pg.core_bank.crm.customers',
        ],
      },
    })

    // 3. Trigger initial AI drafting via DataAgent
    const draftRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/proposals/initial-draft`,
      payload: {},
    })
    expect(draftRes.statusCode).toBe(200)
    const batch = ontologyProposalBatchSchema.parse(draftRes.json())
    expect(batch.items).toHaveLength(4) // 2 objects + 1 link + 1 filter

    // Verify PII sample values were STRICTLY excluded from the prompt sent to DataAgent
    const draftPrompt = capturedPrompts[capturedPrompts.length - 1]
    expect(draftPrompt).toContain('[MODE: INITIAL_DRAFT]')
    expect(draftPrompt).not.toContain('123-45-6789')
    expect(draftPrompt).not.toContain('alice@secret.example.com')
    expect(draftPrompt).toContain('[PII_REDACTED]')
    // Verify non-PII low-cardinality enums WERE included
    expect(draftPrompt).toContain('ACTIVE')
    expect(draftPrompt).toContain('DELINQUENT')

    // Verify workspace Draft was NOT mutated silently
    const wsBeforeAccept = ontologyWorkspaceDetailSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}` })).json(),
    )
    expect(wsBeforeAccept.draft.objects).toHaveLength(0)
    expect(wsBeforeAccept.pendingProposalCount).toBe(4)

    // 4. Edit Loan object proposal BEFORE accepting it
    const loanProposal = batch.items.find(
      (i) => i.entityType === 'object' && i.after?.apiName === 'loan',
    )!
    const tweakedLoan = structuredClone(loanProposal.after) as ObjectTypeSpec
    tweakedLoan.displayName = 'Retail Loan Contract'
    const editRes = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws.id}/proposals/items/${loanProposal.id}`,
      payload: { after: tweakedLoan },
    })
    expect(editRes.statusCode).toBe(200)

    // Accept the tweaked Loan item individually
    const acceptLoanRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/proposals/items/${loanProposal.id}/resolve`,
      payload: { action: 'accept' },
    })
    expect(acceptLoanRes.statusCode).toBe(200)
    expect(acceptLoanRes.json().workspace.draft.objects).toHaveLength(1)
    expect(acceptLoanRes.json().workspace.draft.objects[0].displayName).toBe('Retail Loan Contract')

    // Reject the Business Filter individually — verify Draft remains untouched
    const filterProposal = batch.items.find((i) => i.entityType === 'businessFilter')!
    const rejectFilterRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/proposals/items/${filterProposal.id}/resolve`,
      payload: { action: 'reject' },
    })
    expect(rejectFilterRes.statusCode).toBe(200)
    expect(rejectFilterRes.json().workspace.draft.businessFilters).toHaveLength(0)

    // 5. Bulk Accept All remaining pending items (Customer Object + Borrowed By Link)
    const acceptAllRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/proposals/resolve-all`,
      payload: { action: 'accept' },
    })
    expect(acceptAllRes.statusCode).toBe(200)
    const finalWs = ontologyWorkspaceDetailSchema.parse(acceptAllRes.json().workspace)
    expect(finalWs.draft.objects).toHaveLength(2)
    expect(finalWs.draft.links).toHaveLength(1)
    expect(finalWs.draft.businessFilters).toHaveLength(0)
    expect(finalWs.pendingProposalCount).toBe(0)
    expect(acceptAllRes.json().proposal).toBeNull()

    await app.close()
    await db.close()
  })
})
