import { describe, expect, it } from 'vitest'
import {
  ontologyWorkspaceDetailSchema,
  schemaDriftReportSchema,
  type OntologyDraft,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('Physical catalog bindings (all 4 shapes) & OpenMetadata schema-drift detection', () => {
  async function setupWithTables() {
    const omState = createDefaultMockOmState()
    // Add a 1:1 extension table and an M:N bridge table for complete binding coverage
    omState.tables.push(
      {
        id: 'tbl-loan-ext',
        name: 'loan_risk_profile',
        fullyQualifiedName: 'prod_pg.core_bank.lending.loan_risk_profile',
        tableType: 'Regular',
        description: '1:1 risk extension table for loans',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'lending', fullyQualifiedName: 'prod_pg.core_bank.lending' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        columns: [
          { name: 'loan_id', dataType: 'VARCHAR', constraint: 'PRIMARY_KEY' },
          { name: 'risk_grade', dataType: 'VARCHAR' },
          { name: 'credit_score', dataType: 'INT' },
        ],
      },
      {
        id: 'tbl-bridge',
        name: 'loan_collateral_bridge',
        fullyQualifiedName: 'prod_pg.core_bank.lending.loan_collateral_bridge',
        tableType: 'Regular',
        description: 'M:N bridge table mapping loans to collateral assets',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'lending', fullyQualifiedName: 'prod_pg.core_bank.lending' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        columns: [
          { name: 'loan_id', dataType: 'VARCHAR' },
          { name: 'collateral_id', dataType: 'VARCHAR' },
        ],
      },
      {
        id: 'tbl-collateral',
        name: 'collaterals',
        fullyQualifiedName: 'prod_pg.core_bank.lending.collaterals',
        tableType: 'Regular',
        description: 'Pledged collateral assets',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'lending', fullyQualifiedName: 'prod_pg.core_bank.lending' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        columns: [
          { name: 'collateral_id', dataType: 'VARCHAR', constraint: 'PRIMARY_KEY' },
          { name: 'appraised_value', dataType: 'DECIMAL' },
        ],
      },
    )

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
    })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    return { app, db, omState }
  }

  function fullBoundDraft(): OntologyDraft {
    return {
      objects: [
        {
          id: 'obj_loan',
          apiName: 'retail_loan',
          displayName: 'Retail Loan',
          description: 'Sub-entity filtered loan with 1:1 risk extension table',
          synonyms: ['Loan'],
          binding: {
            primaryTableFqn: 'prod_pg.core_bank.lending.loans',
            rowFilterSql: "loan_status <> 'ARCHIVED'",
            extensionTables: [
              {
                id: 'ext_1',
                tableFqn: 'prod_pg.core_bank.lending.loan_risk_profile',
                alias: 'rp',
                joinType: 'LEFT',
                primaryColumn: 'loan_id',
                extensionColumn: 'loan_id',
              },
            ],
          },
          properties: [
            {
              id: 'p_loan_id',
              apiName: 'loan_id',
              displayName: 'Loan ID',
              dataType: 'STRING',
              description: '',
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
              id: 'p_risk_grade',
              apiName: 'risk_grade',
              displayName: 'Risk Grade',
              dataType: 'STRING',
              description: 'From 1:1 extension table',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.loan_risk_profile',
                columnName: 'risk_grade',
                sqlExpression: '',
              },
            },
            {
              id: 'p_is_overdue',
              apiName: 'is_overdue_flag',
              displayName: 'Is Overdue',
              dataType: 'BOOLEAN',
              description: 'Scalar SQL expression property',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'expression',
                tableFqn: '',
                columnName: '',
                sqlExpression: 'CASE WHEN overdue_days > 0 THEN TRUE ELSE FALSE END',
              },
            },
          ],
        },
        {
          id: 'obj_customer',
          apiName: 'customer',
          displayName: 'Customer',
          description: 'Cross-domain customer entity',
          synonyms: [],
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
              description: '',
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
        {
          id: 'obj_collateral',
          apiName: 'collateral',
          displayName: 'Collateral',
          description: 'Collateral asset',
          synonyms: [],
          binding: {
            primaryTableFqn: 'prod_pg.core_bank.lending.collaterals',
            rowFilterSql: '',
            extensionTables: [],
          },
          properties: [
            {
              id: 'p_col_id',
              apiName: 'collateral_id',
              displayName: 'Collateral ID',
              dataType: 'STRING',
              description: '',
              isPrimaryKey: true,
              isTitle: true,
              synonyms: [],
              enumDescriptions: [],
              binding: {
                mode: 'column',
                tableFqn: 'prod_pg.core_bank.lending.collaterals',
                columnName: 'collateral_id',
                sqlExpression: '',
              },
            },
          ],
        },
      ],
      links: [
        {
          id: 'lnk_fk',
          apiName: 'borrowed_by',
          displayName: 'Borrowed By',
          sourceObjectId: 'obj_loan',
          targetObjectId: 'obj_customer',
          direction: 'directed',
          cardinality: '1:N',
          description: 'Direct FK link',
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
        {
          id: 'lnk_mn',
          apiName: 'secured_by',
          displayName: 'Secured By',
          sourceObjectId: 'obj_loan',
          targetObjectId: 'obj_collateral',
          direction: 'directed',
          cardinality: 'M:N',
          description: 'M:N bridge table link',
          binding: {
            mode: 'bridge_table',
            joinColumns: [],
            bridgeTableFqn: 'prod_pg.core_bank.lending.loan_collateral_bridge',
            sourceKeyColumn: 'loan_id',
            bridgeSourceColumn: 'loan_id',
            bridgeTargetColumn: 'collateral_id',
            targetKeyColumn: 'collateral_id',
          },
        },
      ],
      metrics: [
        {
          id: 'met_total_principal',
          apiName: 'total_principal',
          displayName: 'Total Principal',
          description: 'Sum of loan principal',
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
          id: 'flt_delinquent',
          apiName: 'delinquent_loans',
          displayName: 'Delinquent Loans',
          objectTypeId: 'obj_loan',
          description: 'Overdue loans > 30 days',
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

  it('validates all four physical binding shapes cleanly with zero drift errors', async () => {
    const { app, db } = await setupWithTables()

    const wsRes = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'Cross-Domain Lending' },
    })
    const ws = ontologyWorkspaceDetailSchema.parse(wsRes.json())

    // Attach cross-domain tables
    await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws.id}`,
      payload: {
        selectedTables: [
          'prod_pg.core_bank.lending.loans',
          'prod_pg.core_bank.lending.loan_risk_profile',
          'prod_pg.core_bank.crm.customers',
          'prod_pg.core_bank.lending.collaterals',
          'prod_pg.core_bank.lending.loan_collateral_bridge',
        ],
      },
    })

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: fullBoundDraft(),
    })

    const driftRes = await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}/drift` })
    expect(driftRes.statusCode).toBe(200)
    const report = schemaDriftReportSchema.parse(driftRes.json())
    expect(report.openMetadataConnected).toBe(true)
    expect(report.totalErrors).toBe(0)
    expect(report.totalWarnings).toBe(0)
    expect(Object.keys(report.tableSchemas)).toHaveLength(5)

    await app.close()
    await db.close()
  })

  it('detects schema drift immediately when OpenMetadata drops or renames bound columns across Objects, Links, Metrics, and Filters', async () => {
    const { app, db, omState } = await setupWithTables()

    const wsRes = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'Drift Detection Test' },
    })
    const ws = ontologyWorkspaceDetailSchema.parse(wsRes.json())

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: fullBoundDraft(),
    })

    // Simulate upstream OpenMetadata schema drift:
    // 1. Rename `risk_grade` -> `risk_tier` on extension table
    const extTable = omState.tables.find((t) => t.name === 'loan_risk_profile')!
    extTable.columns = extTable.columns.map((c) =>
      c.name === 'risk_grade' ? { ...c, name: 'risk_tier' } : c,
    )
    // 2. Drop `principal_amount` and `overdue_days` from `loans`
    const loansTable = omState.tables.find((t) => t.name === 'loans')!
    loansTable.columns = loansTable.columns.filter(
      (c) => c.name !== 'principal_amount' && c.name !== 'overdue_days',
    )
    // 3. Drop `collateral_id` from bridge table
    const bridgeTable = omState.tables.find((t) => t.name === 'loan_collateral_bridge')!
    bridgeTable.columns = bridgeTable.columns.filter((c) => c.name !== 'collateral_id')

    const driftRes = await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}/drift` })
    const report = schemaDriftReportSchema.parse(driftRes.json())

    expect(report.totalErrors).toBe(4)
    expect(
      report.issues.some(
        (i) => i.entityKind === 'property' && i.columnName === 'risk_grade' && i.code === 'MISSING_COLUMN',
      ),
    ).toBe(true)
    expect(
      report.issues.some(
        (i) => i.entityKind === 'link' && i.columnName === 'collateral_id' && i.code === 'MISSING_COLUMN',
      ),
    ).toBe(true)
    expect(
      report.issues.some(
        (i) => i.entityKind === 'metric' && i.columnName === 'principal_amount' && i.code === 'MISSING_COLUMN',
      ),
    ).toBe(true)
    expect(
      report.issues.some(
        (i) => i.entityKind === 'businessFilter' && i.columnName === 'overdue_days' && i.code === 'MISSING_COLUMN',
      ),
    ).toBe(true)

    await app.close()
    await db.close()
  })
})
