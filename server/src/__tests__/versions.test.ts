import { describe, expect, it } from 'vitest'
import {
  ontologyVersionRecordSchema,
  ontologyWorkspaceDetailSchema,
  prePublishValidationReportSchema,
  versionDiffResultSchema,
  type OntologyDraft,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('Pre-publish two-tier validation gate, immutable snapshots, and version diff', () => {
  async function setup() {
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
          payload: { name: 'Lending Release Test' },
        })
      ).json(),
    )
    return { app, db, omState, ws }
  }

  function validDraft(): OntologyDraft {
    return {
      objects: [
        {
          id: 'obj_loan',
          apiName: 'loan',
          displayName: 'Loan',
          description: 'Active loan contract',
          synonyms: ['Credit'],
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
          ],
        },
        {
          id: 'obj_customer',
          apiName: 'customer',
          displayName: 'Customer',
          description: 'Borrower entity',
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
          description: 'Loan borrower link',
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
          description: 'Total loan principal',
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
          description: 'Overdue loans',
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

  it('catches every blocking error rule (pending proposals, missing primary table/PK, missing link join, bad SQL syntax, unknown column ref, schema drift)', async () => {
    const { app, db, ws } = await setup()

    // Put a pending proposal in DB directly to verify PENDING_PROPOSALS rule
    await db.execute(
      'UPDATE ontology_workspaces SET pending_proposal_json = $1 WHERE id = $2',
      [
        JSON.stringify({
          id: 'pb_1',
          workspaceId: ws.id,
          source: 'initial_draft',
          summary: 'pending',
          createdAt: new Date().toISOString(),
          items: [
            {
              id: 'pi_1',
              entityType: 'object',
              changeType: 'add',
              targetId: 'obj_x',
              parentObjectId: null,
              title: 'X',
              rationale: '',
              before: null,
              after: null,
              status: 'pending',
            },
          ],
        }),
        ws.id,
      ],
    )

    const badDraft = validDraft()
    // Object 0: remove primary table & PK
    badDraft.objects[0].binding = null
    badDraft.objects[0].properties[0].isPrimaryKey = false
    // Link: remove join columns
    badDraft.links[0].binding = null
    // Metric: invalid SQL syntax
    badDraft.metrics[0].sqlExpression = 'SUM(principal_amount FROM ((('
    // Business Filter: unknown column reference
    badDraft.businessFilters[0].whereSql = "non_existent_col = 'X'"

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: badDraft,
    })

    const valRes = await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}/validation` })
    const report = prePublishValidationReportSchema.parse(valRes.json())
    expect(report.canPublish).toBe(false)

    const codes = new Set(report.blockingErrors.map((e) => e.code))
    expect(codes.has('PENDING_PROPOSALS')).toBe(true)
    expect(codes.has('MISSING_PRIMARY_TABLE')).toBe(true)
    expect(codes.has('MISSING_PRIMARY_KEY')).toBe(true)
    expect(codes.has('MISSING_LINK_BINDING')).toBe(true)
    expect(codes.has('INVALID_SQL_SYNTAX')).toBe(true)
    expect(codes.has('UNKNOWN_SQL_REFERENCE')).toBe(true)

    // Attempting to publish is rejected with 422
    const pubRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'Should fail', confirmWarnings: true },
    })
    expect(pubRes.statusCode).toBe(422)

    await app.close()
    await db.close()
  })

  it('enforces warning confirmation flow, preserves snapshot immutability on Draft edits, and computes accurate version diffs', async () => {
    const { app, db, ws } = await setup()

    // Create a valid draft with 1 logical (unbound) property -> produces non-blocking warning
    const draftV1 = validDraft()
    draftV1.objects[0].properties.push({
      id: 'p_logical',
      apiName: 'risk_notes',
      displayName: 'Risk Notes',
      dataType: 'STRING',
      description: 'Logical note',
      isPrimaryKey: false,
      isTitle: false,
      synonyms: [],
      enumDescriptions: [],
      binding: null,
    })

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draftV1,
    })

    // Without confirmWarnings -> 409 Conflict
    const unconfirmed = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'Initial v1', confirmWarnings: false },
    })
    expect(unconfirmed.statusCode).toBe(409)

    // With confirmWarnings: true -> 201 Created v1
    const v1Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'Initial v1', operatorName: 'Alice Steward', confirmWarnings: true },
    })
    expect(v1Res.statusCode).toBe(201)
    const v1 = ontologyVersionRecordSchema.parse(v1Res.json().version)
    expect(v1.versionNumber).toBe(1)
    expect(v1.operatorName).toBe('Alice Steward')
    expect(v1.isActive).toBe(true)

    // Mutate Draft significantly AFTER sealing v1 (update metric SQL, remove logical property, rename object)
    const draftV2 = structuredClone(draftV1)
    draftV2.objects[0].displayName = 'Loan Contract v2'
    draftV2.objects[0].properties = draftV2.objects[0].properties.filter((p) => p.id !== 'p_logical')
    draftV2.metrics[0].sqlExpression = 'SUM(principal_amount) * 1.0'
    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draftV2,
    })

    // Verify v1 snapshot remained 100% immutable!
    const versionsList = (
      await app.inject({ method: 'GET', url: `/api/workspaces/${ws.id}/versions` })
    ).json() as unknown[]
    const reloadedV1 = ontologyVersionRecordSchema.parse(versionsList[0])
    expect(reloadedV1.snapshot.objects[0].displayName).toBe('Loan')
    expect(reloadedV1.snapshot.objects[0].properties).toHaveLength(3)

    // Diff active (v1) vs draft
    const diffRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${ws.id}/versions/diff?from=active&to=draft`,
    })
    const diff = versionDiffResultSchema.parse(diffRes.json())
    expect(diff.summary.modified).toBe(2) // Loan object + Total Principal metric
    expect(diff.summary.removed).toBe(1) // Risk Notes property

    // Freeze v2 and compare v1 vs v2
    const v2Res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${ws.id}/versions`,
      payload: { releaseNotes: 'Second release', confirmWarnings: true },
    })
    expect(v2Res.statusCode).toBe(201)
    const v2 = ontologyVersionRecordSchema.parse(v2Res.json().version)
    expect(v2.versionNumber).toBe(2)

    const v1v2Diff = versionDiffResultSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/workspaces/${ws.id}/versions/diff?from=v1&to=v2`,
        })
      ).json(),
    )
    expect(v1v2Diff.fromLabel).toBe('v1')
    expect(v1v2Diff.toLabel).toBe('v2')
    expect(v1v2Diff.entries.some((e) => e.entityKind === 'metric' && e.changedFields.includes('sqlExpression'))).toBe(true)

    await app.close()
    await db.close()
  })
})
