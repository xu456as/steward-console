import { describe, expect, it } from 'vitest'
import {
  ontologyVersionRecordSchema,
  ontologyWorkspaceDetailSchema,
  type OntologyDraft,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('Idempotent OpenMetadata publisher, dual-channel contract, external-tag safety, retry & hardDelete rollback', () => {
  function v1Draft(): OntologyDraft {
    return {
      objects: [
        {
          id: 'obj_loan',
          apiName: 'loan',
          displayName: 'Loan',
          description: 'Retail lending contract',
          synonyms: ['Credit Facility'],
          binding: {
            primaryTableFqn: 'prod_pg.core_bank.lending.loans',
            rowFilterSql: "loan_status <> 'CANCELLED'",
            extensionTables: [],
          },
          properties: [
            {
              id: 'p_loan_id',
              apiName: 'loan_id',
              displayName: 'Loan ID',
              dataType: 'STRING',
              description: 'Primary key',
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
              id: 'p_ssn_ref',
              apiName: 'borrower_ssn',
              displayName: 'Borrower SSN',
              dataType: 'STRING',
              description: 'PII tagged column to prove external PII tags survive patch!',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.loans',
                columnName: 'borrower_ssn',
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
          synonyms: ['Borrower'],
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
              isTitle: true,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.crm.customers',
                columnName: 'customer_id',
                sqlExpression: '',
              },
            },
          ],
        },
      ],
      links: [
        {
          id: 'lnk_1',
          apiName: 'borrowed_by',
          displayName: 'Borrowed By',
          sourceObjectId: 'obj_loan',
          targetObjectId: 'obj_customer',
          direction: 'directed',
          cardinality: '1:N',
          description: 'Loan belongs to customer',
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
          id: 'met_1',
          apiName: 'total_principal',
          displayName: 'Total Principal',
          description: 'Sum of original loan principal',
          unit: 'USD',
          granularity: 'month',
          sqlExpression: 'SUM(principal_amount)',
          objectTypeId: 'obj_loan',
          sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
          sourceColumnFqns: ['prod_pg.core_bank.lending.loans.principal_amount'],
        },
      ],
      businessFilters: [
        {
          id: 'flt_1',
          apiName: 'delinquent_loans',
          displayName: 'Delinquent Loans',
          objectTypeId: 'obj_loan',
          description: 'Overdue loans past 30 days',
          whereSql: "loan_status = 'DELINQUENT' AND overdue_days > 30",
          sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
          sourceColumnFqns: [
            'prod_pg.core_bank.lending.loans.loan_status',
            'prod_pg.core_bank.lending.loans.overdue_days',
          ],
        },
      ],
    }
  }

  it('publishes dual-channel contracts, preserves external PII/Tier tags, retries idempotently after partial failure, and hard-deletes obsolete entities on rollback', async () => {
    const omState = createDefaultMockOmState()
    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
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
          payload: { name: 'Lending Core' },
        })
      ).json(),
    )

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: v1Draft(),
    })

    // Simulate transient failure midway during /api/v1/metrics on first sync attempt
    omState.failOnceOnPathSubstring = '/api/v1/metrics'

    const v1CreateRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'v1 initial', confirmWarnings: true, syncToOpenMetadata: true },
    })
    expect(v1CreateRes.statusCode).toBe(201)
    const v1Failed = ontologyVersionRecordSchema.parse(v1CreateRes.json().version)
    expect(v1Failed.syncStatus).toBe('SYNC_FAILED')
    expect(v1Failed.syncDetails?.errorMessage).toContain('Simulated transient failure')

    // 1-Click Retry Sync idempotently converges to SYNCED without duplicates!
    const retryRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions/${v1Failed.id}/sync`,
      payload: {},
    })
    expect(retryRes.statusCode).toBe(200)
    const v1Synced = ontologyVersionRecordSchema.parse(retryRes.json())
    expect(v1Synced.syncStatus).toBe('SYNCED')
    expect(omState.glossaries.size).toBe(1)
    expect(omState.glossaryTerms.size).toBe(4) // 2 objects + 1 link + 1 filter
    expect(omState.metrics.size).toBe(1)
    expect(omState.metricLineageEdges).toHaveLength(1)

    // Verify dual-channel contract on Loan GlossaryTerm
    const glossaryFqn = v1Synced.syncDetails!.glossaryFqn!
    const loanTerm = omState.glossaryTerms.get(`${glossaryFqn}.loan`)!
    expect(loanTerm.tags.map((t) => t.tagFQN)).toContain('OntologyRole.ObjectType')
    expect(loanTerm.extension?.ontologyVersion).toBe('v1')
    expect(String(loanTerm.extension?.bindingSpecJson)).toContain('prod_pg.core_bank.lending.loans')
    expect(loanTerm.description).toContain('## Semantic SQL Contract')
    expect(loanTerm.description).toContain('loan_status <> \'CANCELLED\'')

    // Verify Link GlossaryTerm has relatedTerms + joinSpecJson
    const linkTerm = omState.glossaryTerms.get(`${glossaryFqn}.link_borrowed_by`)!
    expect(linkTerm.tags.map((t) => t.tagFQN)).toContain('OntologyRole.LinkType')
    expect(linkTerm.relatedTerms).toContain(`${glossaryFqn}.loan`)
    expect(linkTerm.relatedTerms).toContain(`${glossaryFqn}.customer`)
    expect(String(linkTerm.extension?.joinSpecJson)).toContain('customer_id')

    // Verify External Tags (Tier.Tier1, BankingGlossary.LoanContract, PII.Sensitive) are 100% PRESERVED!
    const loansTable = omState.tables.find((t) => t.name === 'loans')!
    const loansTagFqns = (loansTable.tags ?? []).map((t) => t.tagFQN)
    expect(loansTagFqns).toContain('Tier.Tier1')
    expect(loansTagFqns).toContain('BankingGlossary.LoanContract')
    expect(loansTagFqns).toContain(`${glossaryFqn}.loan`)

    const ssnCol = loansTable.columns.find((c) => c.name === 'borrower_ssn')!
    const ssnTags = (ssnCol.tags ?? []).map((t) => t.tagFQN)
    expect(ssnTags).toContain('PII.Sensitive')
    expect(ssnTags).toContain(`${glossaryFqn}.loan`)

    // Now create v2 adding a 3rd Object (Repayment) + 2nd Metric, and sync v2!
    const draftV2 = v1Draft()
    draftV2.objects.push({
      id: 'obj_repayment',
      apiName: 'repayment',
      displayName: 'Repayment',
      description: 'Repayment schedule record',
      synonyms: ['Installment'],
      binding: {
        primaryTableFqn: 'analytics_dw.risk_mart.mart.v_repayment_schedule',
        rowFilterSql: '',
        extensionTables: [],
      },
      properties: [
        {
          id: 'p_rep_id',
          apiName: 'repayment_id',
          displayName: 'Repayment ID',
          dataType: 'STRING',
          description: 'PK',
          isPrimaryKey: true,
          isTitle: true,
          synonyms: [],
          enumDescriptions: [],
          binding: {
            mode: 'column',
            tableFqn: 'analytics_dw.risk_mart.mart.v_repayment_schedule',
            columnName: 'repayment_id',
            sqlExpression: '',
          },
        },
      ],
    })
    draftV2.metrics.push({
      id: 'met_2',
      apiName: 'total_paid',
      displayName: 'Total Paid',
      description: 'Total paid repayments',
      unit: 'USD',
      granularity: 'month',
      sqlExpression: 'SUM(paid_amount)',
      objectTypeId: 'obj_repayment',
      sourceTableFqns: ['analytics_dw.risk_mart.mart.v_repayment_schedule'],
      sourceColumnFqns: ['analytics_dw.risk_mart.mart.v_repayment_schedule.paid_amount'],
    })

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draftV2,
    })

    const v2Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'v2 added Repayment', confirmWarnings: true, syncToOpenMetadata: true },
    })
    const v2 = ontologyVersionRecordSchema.parse(v2Res.json().version)
    expect(v2.syncStatus).toBe('SYNCED')
    expect(omState.glossaryTerms.has(`${glossaryFqn}.repayment`)).toBe(true)
    expect(omState.metrics.size).toBe(2)

    // 1-Click Rollback back to v1!
    const rbRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions/${v1Synced.id}/rollback`,
      payload: {},
    })
    expect(rbRes.statusCode).toBe(200)
    const rolled = ontologyVersionRecordSchema.parse(rbRes.json())
    expect(rolled.versionNumber).toBe(1)
    expect(rolled.isActive).toBe(true)
    expect(rolled.syncStatus).toBe('SYNCED')

    // Verify obsolete v2 Repayment term & Total Paid metric were hard-deleted!
    expect(omState.glossaryTerms.has(`${glossaryFqn}.repayment`)).toBe(false)
    expect(omState.hardDeletedTermIds.length).toBeGreaterThanOrEqual(1)
    expect(omState.metrics.size).toBe(1)
    expect(omState.hardDeletedMetricIds.length).toBeGreaterThanOrEqual(1)

    // Verify Repayment table had managed tag detached, while Loans external PII/Tier tags stayed 100% intact!
    const repaymentTable = omState.tables.find((t) => t.name === 'v_repayment_schedule')!
    expect((repaymentTable.tags ?? []).some((t) => t.tagFQN.startsWith(`${glossaryFqn}.`))).toBe(false)
    expect((loansTable.tags ?? []).map((t) => t.tagFQN)).toContain('Tier.Tier1')
    expect((ssnCol.tags ?? []).map((t) => t.tagFQN)).toContain('PII.Sensitive')

    await app.close()
    await db.close()
  })

  it('detects and surfaces IN_REVIEW status when OpenMetadata glossary reviewers are configured', async () => {
    const omState = createDefaultMockOmState()
    omState.glossaryReviewersEnabled = true

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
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
          payload: { name: 'Reviewed Lending' },
        })
      ).json(),
    )

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: v1Draft(),
    })

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'Needs review', confirmWarnings: true, syncToOpenMetadata: true },
    })
    expect(res.statusCode).toBe(201)
    const ver = ontologyVersionRecordSchema.parse(res.json().version)
    expect(ver.syncStatus).toBe('IN_REVIEW')
    expect(ver.syncDetails?.pendingApprovalItems.length).toBeGreaterThan(0)

    await app.close()
    await db.close()
  })
})
