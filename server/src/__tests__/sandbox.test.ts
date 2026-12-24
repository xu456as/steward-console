import { describe, expect, it } from 'vitest'
import {
  ontologyWorkspaceDetailSchema,
  sandboxTraceSchema,
  type OntologyDraft,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import { createMockDataAgentFetch } from './mockDataAgent.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('Agents NL2SQL Verification Sandbox (Studio Draft vs. Published OpenMetadata dual-mode)', () => {
  function sampleBoundDraft(): OntologyDraft {
    return {
      objects: [
        {
          id: 'obj_loan',
          apiName: 'loan',
          displayName: 'Loan',
          description: 'Active retail loan contract',
          synonyms: ['Loans', 'Credit'],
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
              description: 'PK',
              isPrimaryKey: true,
              isTitle: true,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.loans',
                columnName: 'loan_id',
                sqlExpression: '',
              },
            },
            {
              id: 'p_status',
              apiName: 'loan_status',
              displayName: 'Loan Status',
              dataType: 'ENUM',
              description: 'Status',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.loans',
                columnName: 'loan_status',
                sqlExpression: '',
              },
            },
            {
              id: 'p_principal',
              apiName: 'principal_amount',
              displayName: 'Principal Amount',
              dataType: 'DECIMAL',
              description: 'Principal',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.loans',
                columnName: 'principal_amount',
                sqlExpression: '',
              },
            },
          ],
        },
        {
          id: 'obj_customer',
          apiName: 'customer',
          displayName: 'Customer',
          description: 'Master customer entity',
          synonyms: ['Borrower', 'Customers'],
          binding: {
            primaryTableFqn: 'prod_pg.core_bank.crm.customers',
            rowFilterSql: '',
            extensionTables: [],
          },
          properties: [
            {
              id: 'p_cust_id',
              apiName: 'customer_id',
              displayName: 'Customer ID',
              dataType: 'STRING',
              description: 'PK',
              isPrimaryKey: true,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.crm.customers',
                columnName: 'customer_id',
                sqlExpression: '',
              },
            },
            {
              id: 'p_full_name',
              apiName: 'full_name',
              displayName: 'Full Name',
              dataType: 'STRING',
              description: 'Display name',
              isPrimaryKey: false,
              isTitle: true,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.crm.customers',
                columnName: 'full_name',
                sqlExpression: '',
              },
            },
          ],
        },
      ],
      links: [
        {
          id: 'lnk_borrowed_by',
          apiName: 'borrowed_by',
          displayName: 'Borrowed By',
          sourceObjectId: 'obj_loan',
          targetObjectId: 'obj_customer',
          direction: 'directed',
          cardinality: '1:N',
          description: 'Loan borrowed by customer',
          binding: {
            mode: 'foreign_key',
            joinColumns: [{ sourceColumn: 'customer_id', targetColumn: 'customer_id' }],
            bridgeTableFqn: '',
            sourceKeyColumn: '',
            bridgeSourceColumn: '',
            bridgeTargetColumn: '',
            targetKeyColumn: '',
          },
        },
      ],
      metrics: [
        {
          id: 'met_total_principal',
          apiName: 'total_principal',
          displayName: 'Total Principal',
          description: 'Sum of original principal amount',
          unit: 'USD',
          granularity: 'month',
          sqlExpression: 'SUM(t1.principal_amount)',
          objectTypeId: 'obj_loan',
          sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
          sourceColumnFqns: ['prod_pg.core_bank.lending.loans.principal_amount'],
        },
      ],
      businessFilters: [
        {
          id: 'flt_delinquent',
          apiName: 'delinquent_loans',
          displayName: 'Delinquent Loans',
          objectTypeId: 'obj_loan',
          description: 'Loans in delinquent status past 30 days',
          whereSql: "t1.loan_status = 'DELINQUENT' AND t1.overdue_days > 30",
          sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
          sourceColumnFqns: [
            'prod_pg.core_bank.lending.loans.loan_status',
            'prod_pg.core_bank.lending.loans.overdue_days',
          ],
        },
      ],
    }
  }

  it('generates and AST-validates multi-table join + metric + filter SQL across both Studio Draft and Published OpenMetadata modes, and catches hallucinated columns', async () => {
    const omState = createDefaultMockOmState()
    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
      readOnlySqlExecutor: {
        async executeReadOnly() {
          return {
            rowCount: 1,
            previewRows: [{ full_name: 'Bob Wang', total_principal: 120000 }],
          }
        },
      },
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: { baseUrl: 'https://om.internal.example.com', botToken: omState.validAdminToken },
    })

    const ws = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Lending Analytics' },
        })
      ).json(),
    )

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: sampleBoundDraft(),
    })

    const question = 'Show total principal of delinquent loans grouped by customer'

    // 1. Studio Draft Mode (before publishing!)
    const draftRunRes = await app.inject({
      method: 'POST',
      url: '/api/sandbox/query',
      payload: { workspaceId: ws.id, mode: 'draft', question },
    })
    expect(draftRunRes.statusCode).toBe(200)
    const draftTrace = sandboxTraceSchema.parse(draftRunRes.json())
    expect(draftTrace.mode).toBe('draft')
    expect(draftTrace.stage1Recalled.some((r) => r.kind === 'object' && r.apiName === 'loan')).toBe(true)
    expect(draftTrace.stage1Recalled.some((r) => r.kind === 'object' && r.apiName === 'customer')).toBe(true)
    expect(draftTrace.stage1Recalled.some((r) => r.kind === 'metric' && r.apiName === 'total_principal')).toBe(true)
    expect(draftTrace.stage1Recalled.some((r) => r.kind === 'businessFilter' && r.apiName === 'delinquent_loans')).toBe(true)
    expect(draftTrace.stage2Bindings.joinPaths).toHaveLength(1)
    expect(draftTrace.stage3Sql).toContain('LEFT JOIN crm.customers')
    expect(draftTrace.stage3Sql).toContain('SUM(t1.principal_amount)')
    expect(draftTrace.stage3Sql).toContain("t1.loan_status = 'DELINQUENT'")
    expect(draftTrace.stage4Validation.astParsed).toBe(true)
    expect(draftTrace.stage4Validation.valid).toBe(true)
    expect(draftTrace.stage4Validation.readOnlyExecution?.executed).toBe(true)

    // 2. Publish v1 to OpenMetadata, then mutate local Draft so Published OpenMetadata mode proves it reads ONLY from OpenMetadata APIs!
    const pubRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'v1', confirmWarnings: true, syncToOpenMetadata: true },
    })
    expect(pubRes.statusCode).toBe(201)

    // Clear local draft completely to prove Published mode relies strictly on live OpenMetadata retrieval
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: { objects: [], links: [], metrics: [], businessFilters: [] },
    })

    const pubRunRes = await app.inject({
      method: 'POST',
      url: '/api/sandbox/query',
      payload: { workspaceId: ws.id, mode: 'published', question },
    })
    expect(pubRunRes.statusCode).toBe(200)
    const pubTrace = sandboxTraceSchema.parse(pubRunRes.json())
    expect(pubTrace.mode).toBe('published')
    expect(pubTrace.stage1Recalled.every((r) => r.source === 'openmetadata_api')).toBe(true)
    expect(pubTrace.stage2Bindings.joinPaths).toHaveLength(1)
    expect(pubTrace.stage3Sql).toContain('LEFT JOIN crm.customers')
    expect(pubTrace.stage3Sql).toContain('SUM(t1.principal_amount)')
    expect(pubTrace.stage4Validation.astParsed).toBe(true)
    expect(pubTrace.stage4Validation.valid).toBe(true)

    // 3. Static SQL AST validation catches hallucinated columns as actionable error diagnostics!
    const badSqlRes = await app.inject({
      method: 'POST',
      url: '/api/sandbox/query',
      payload: {
        workspaceId: ws.id,
        mode: 'published',
        question,
        overrideSqlForValidation:
          'SELECT t1.hallucinated_column, SUM(t1.principal_amount) FROM lending.loans AS t1 LEFT JOIN crm.customers AS t2 ON t1.customer_id = t2.customer_id GROUP BY t1.hallucinated_column',
      },
    })
    expect(badSqlRes.statusCode).toBe(200)
    const badTrace = sandboxTraceSchema.parse(badSqlRes.json())
    expect(badTrace.stage4Validation.astParsed).toBe(true)
    expect(badTrace.stage4Validation.valid).toBe(false)
    expect(
      badTrace.stage4Validation.diagnostics.some(
        (d) => d.code === 'UNKNOWN_COLUMN' && d.message.includes('hallucinated_column'),
      ),
    ).toBe(true)

    // History persisted
    const histRes = await app.inject({ method: 'GET', url: `/api/sandbox/history/${ws.id}` })
    expect(histRes.statusCode).toBe(200)
    expect(histRes.json()).toHaveLength(3)

    await app.close()
    await db.close()
  })

  it('delegates NL2SQL generation to DataAgent when configured and records agentTrace alongside Stage 4 AST validation', async () => {
    const omState = createDefaultMockOmState()
    const capturedPrompts: string[] = []
    const mockDataAgentFetch = createMockDataAgentFetch({
      onRun(req) {
        capturedPrompts.push(req.messages.map((m) => m.content).join('\n'))
        const sql =
          "SELECT t2.full_name, SUM(t1.principal_amount) AS total_principal FROM lending.loans AS t1 LEFT JOIN crm.customers AS t2 ON t1.customer_id = t2.customer_id WHERE t1.loan_status = 'DELINQUENT' AND t1.overdue_days > 30 GROUP BY t2.full_name"
        return [
          { type: 'RUN_STARTED', threadId: req.threadId, runId: req.runId },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_ctx',
            toolCallName: 'steward-console__save_sandbox_context',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_ctx',
            content: JSON.stringify({ kind: 'steward.sandbox_context', saved: true, table_count: 2 }),
          },
          { type: 'SUBAGENT_STARTED', subagentRunId: 'sub_nl2sql', subagentName: 'nl2sql' },
          {
            type: 'SUBAGENT_FINISHED',
            subagentRunId: 'sub_nl2sql',
            subagentName: 'nl2sql',
            summary: 'Validated SQL via nl2sql workflow',
          },
          {
            type: 'TOOL_CALL_START',
            toolCallId: 'tc_sql',
            toolCallName: 'steward-console__emit_sandbox_sql',
          },
          {
            type: 'TOOL_CALL_RESULT',
            toolCallId: 'tc_sql',
            content: JSON.stringify({
              kind: 'steward.sandbox_sql',
              sql,
              rationale: 'Verified join and delinquent filter via DataAgent NL2SQL',
              dialect: 'postgres',
            }),
          },
          {
            type: 'RUN_FINISHED',
            threadId: req.threadId,
            runId: req.runId,
            metadata: { status: 'completed', durationMs: 88 },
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
          payload: { name: 'DataAgent Sandbox Workspace' },
        })
      ).json(),
    )
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: sampleBoundDraft(),
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/sandbox/query',
      payload: {
        workspaceId: ws.id,
        mode: 'draft',
        question: 'Show total principal of delinquent loans grouped by customer',
      },
    })
    expect(res.statusCode).toBe(200)
    const trace = sandboxTraceSchema.parse(res.json())
    expect(capturedPrompts[0]).toContain('[MODE: NL2SQL_SANDBOX]')
    expect(trace.stage3Generator).toBe('dataagent_nl2sql')
    expect(trace.stage4Validation.valid).toBe(true)
    expect(trace.agentTrace).not.toBeNull()
    expect(trace.agentTrace!.toolCalls.some((t) => t.name === 'nl2sql')).toBe(true)
    expect(trace.agentTrace!.toolCalls.some((t) => t.name === 'emit_sandbox_sql')).toBe(true)

    await app.close()
    await db.close()
  })
})
