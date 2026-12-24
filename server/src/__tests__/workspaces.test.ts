import { describe, expect, it } from 'vitest'
import {
  ontologyWorkspaceDetailSchema,
  ontologyWorkspaceSummarySchema,
  parseSkillMarkdown,
  type OntologyDraft,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'

describe('Ontology Workspace CRUD, Draft persistence, and referential integrity', () => {
  async function setup() {
    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({ db })
    return { app, db }
  }

  function sampleDraft(): OntologyDraft {
    return {
      objects: [
        {
          id: 'obj_loan',
          apiName: 'loan',
          displayName: 'Loan',
          description: 'A lending agreement',
          synonyms: ['Credit Facility'],
          binding: null,
          properties: [
            {
              id: 'prop_loan_id',
              apiName: 'loan_id',
              displayName: 'Loan ID',
              dataType: 'STRING',
              description: 'Primary key',
              isPrimaryKey: true,
              isTitle: true,
              synonyms: [],
              enumDescriptions: [],
              binding: null,
            },
            {
              id: 'prop_status',
              apiName: 'loan_status',
              displayName: 'Loan Status',
              dataType: 'ENUM',
              description: 'Lifecycle state',
              isPrimaryKey: false,
              isTitle: false,
              synonyms: ['status'],
              enumDescriptions: [
                { value: 'ACTIVE', description: 'Accruing normally' },
                { value: 'DELINQUENT', description: 'Past due date' },
              ],
              binding: null,
            },
          ],
        },
        {
          id: 'obj_customer',
          apiName: 'customer',
          displayName: 'Customer',
          description: 'Borrower entity',
          synonyms: ['Borrower'],
          binding: null,
          properties: [
            {
              id: 'prop_cust_id',
              apiName: 'customer_id',
              displayName: 'Customer ID',
              dataType: 'STRING',
              description: 'PK',
              isPrimaryKey: true,
              isTitle: false,
              synonyms: [],
              enumDescriptions: [],
              binding: null,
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
          description: 'Each loan belongs to a borrower',
          binding: null,
        },
      ],
      metrics: [
        {
          id: 'met_delinquency',
          apiName: 'delinquency_rate',
          displayName: 'Delinquency Rate',
          description: 'Share of delinquent loans',
          unit: '%',
          granularity: 'month',
          sqlExpression: 'COUNT(CASE WHEN loan_status = \'DELINQUENT\' THEN 1 END) * 1.0 / COUNT(*)',
          objectTypeId: 'obj_loan',
          sourceTableFqns: [],
          sourceColumnFqns: [],
        },
      ],
      businessFilters: [
        {
          id: 'flt_overdue',
          apiName: 'overdue_loans',
          displayName: 'Overdue Loans',
          objectTypeId: 'obj_loan',
          description: 'Loans currently in delinquent status',
          whereSql: "loan_status = 'DELINQUENT'",
          sourceTableFqns: [],
          sourceColumnFqns: [],
        },
      ],
    }
  }

  it('creates, lists, renames, updates, and deletes independent Ontology Workspaces', async () => {
    const { app, db } = await setup()

    const c1 = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: {
        name: 'Retail Lending',
        description: 'Loans and repayments',
        primaryDomainFqn: 'Finance.Lending',
      },
    })
    expect(c1.statusCode).toBe(201)
    const ws1 = ontologyWorkspaceDetailSchema.parse(c1.json())
    expect(ws1.name).toBe('Retail Lending')
    expect(ws1.draft.objects).toEqual([])

    const c2 = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'Customer 360', description: 'CRM ontology' },
    })
    expect(c2.statusCode).toBe(201)
    const ws2 = ontologyWorkspaceDetailSchema.parse(c2.json())

    // List both
    const listRes = await app.inject({ method: 'GET', url: '/api/workspaces' })
    const list = (listRes.json() as unknown[]).map((x) => ontologyWorkspaceSummarySchema.parse(x))
    expect(list).toHaveLength(2)

    // Rename ws1
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${ws1.id}`,
      payload: { name: 'Retail Lending v2', description: 'Updated scope' },
    })
    expect(patchRes.statusCode).toBe(200)
    expect(patchRes.json().name).toBe('Retail Lending v2')

    // Delete ws2
    const delRes = await app.inject({ method: 'DELETE', url: `/api/workspaces/${ws2.id}` })
    expect(delRes.statusCode).toBe(204)

    const afterList = await app.inject({ method: 'GET', url: '/api/workspaces' })
    expect(afterList.json()).toHaveLength(1)

    await app.close()
    await db.close()
  })

  it('persists full Draft meta-model and preserves Link/Filter integrity on Object rename', async () => {
    const { app, db } = await setup()
    const created = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'Lending Studio' },
    })
    const ws = ontologyWorkspaceDetailSchema.parse(created.json())

    const draft = sampleDraft()
    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draft,
    })
    expect(putRes.statusCode).toBe(200)
    const saved = ontologyWorkspaceDetailSchema.parse(putRes.json())
    expect(saved.objectCount).toBe(2)
    expect(saved.linkCount).toBe(1)
    expect(saved.metricCount).toBe(1)
    expect(saved.filterCount).toBe(1)

    // Rename Object Type apiName & displayName — Links & Business Filters remain intact by stable ID
    draft.objects[0].apiName = 'loan_contract'
    draft.objects[0].displayName = 'Loan Contract'
    const renamedRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draft,
    })
    expect(renamedRes.statusCode).toBe(200)
    const renamed = ontologyWorkspaceDetailSchema.parse(renamedRes.json())
    expect(renamed.draft.links[0].sourceObjectId).toBe('obj_loan')
    expect(renamed.draft.businessFilters[0].objectTypeId).toBe('obj_loan')

    await app.close()
    await db.close()
  })

  it('enforces referential integrity on dangling links/filters and requires cascade when deleting referenced Objects', async () => {
    const { app, db } = await setup()
    const created = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      payload: { name: 'Integrity Test' },
    })
    const ws = ontologyWorkspaceDetailSchema.parse(created.json())
    const draft = sampleDraft()

    await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: draft,
    })

    // Attempt to save draft with dangling link target -> 400
    const brokenDraft = structuredClone(draft)
    brokenDraft.links[0].targetObjectId = 'obj_nonexistent'
    const badRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws.id}/draft`,
      payload: brokenDraft,
    })
    expect(badRes.statusCode).toBe(400)
    expect(badRes.json().message).toContain('missing target Object Type')

    // Attempt to delete referenced Object without cascade -> 409 Conflict
    const conflictRes = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${ws.id}/draft/objects/obj_loan?cascade=false`,
    })
    expect(conflictRes.statusCode).toBe(409)
    expect(conflictRes.json().message).toContain('Borrowed By')
    expect(conflictRes.json().message).toContain('Overdue Loans')

    // Delete with cascade=true removes Object, referencing Links, and referencing Business Filters atomically
    const cascadeRes = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${ws.id}/draft/objects/obj_loan?cascade=true`,
    })
    expect(cascadeRes.statusCode).toBe(200)
    const afterCascade = ontologyWorkspaceDetailSchema.parse(cascadeRes.json())
    expect(afterCascade.draft.objects.map((o) => o.id)).toEqual(['obj_customer'])
    expect(afterCascade.draft.links).toHaveLength(0)
    expect(afterCascade.draft.businessFilters).toHaveLength(0)
    expect(afterCascade.draft.metrics[0].objectTypeId).toBeNull()

    await app.close()
    await db.close()
  })

  it('persists per-workspace modeling skills, rejects duplicate IDs, and tracks enabled counts independently', async () => {
    const { app, db } = await setup()

    const ws1 = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Lending Domain' },
        })
      ).json(),
    )
    const ws2 = ontologyWorkspaceDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/workspaces',
          payload: { name: 'Payments Domain' },
        })
      ).json(),
    )

    expect(ws1.skills).toEqual([])
    expect(ws1.skillsCount).toBe(0)
    expect(ws1.enabledSkillsCount).toBe(0)

    // Save skills via PUT /skills
    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws1.id}/skills`,
      payload: {
        skills: [
          {
            id: 'skill_naming',
            name: 'Lending Naming Standard',
            description: 'Object and property naming rules',
            content: '# Naming\n- Always use singular nouns.',
            enabled: true,
            sourceFilename: 'SKILL.md',
          },
          {
            id: 'skill_legacy',
            name: 'Legacy Rules',
            description: 'Disabled legacy mapping',
            content: 'Use old table prefixes.',
            enabled: false,
            sourceFilename: null,
          },
        ],
      },
    })
    expect(putRes.statusCode).toBe(200)
    const updated1 = ontologyWorkspaceDetailSchema.parse(putRes.json())
    expect(updated1.skills).toHaveLength(2)
    expect(updated1.skillsCount).toBe(2)
    expect(updated1.enabledSkillsCount).toBe(1)

    // Workspace 2 remains completely isolated
    const fetched2 = ontologyWorkspaceDetailSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/workspaces/${ws2.id}` })).json(),
    )
    expect(fetched2.skills).toEqual([])
    expect(fetched2.enabledSkillsCount).toBe(0)

    // Duplicate skill IDs are rejected with 400
    const dupRes = await app.inject({
      method: 'PUT',
      url: `/api/workspaces/${ws1.id}/skills`,
      payload: {
        skills: [
          { id: 'skill_dup', name: 'A', content: 'Rule A', enabled: true },
          { id: 'skill_dup', name: 'B', content: 'Rule B', enabled: true },
        ],
      },
    })
    expect(dupRes.statusCode).toBe(400)
    expect(dupRes.json().message).toContain('Duplicate Skill ID')

    // Markdown parser extracts YAML frontmatter and H1 fallback cleanly
    const parsedFm = parseSkillMarkdown(
      '---\nname: risk-skill\ndescription: Risk modeling rules\n---\n# Heading\nBody rules.',
      'SKILL.md',
    )
    expect(parsedFm).toEqual({
      name: 'risk-skill',
      description: 'Risk modeling rules',
      content: '# Heading\nBody rules.',
      sourceFilename: 'SKILL.md',
    })

    const parsedH1 = parseSkillMarkdown('# E-commerce Order Skill\nSplit B2B and B2C orders.', 'orders.md')
    expect(parsedH1.name).toBe('E-commerce Order Skill')
    expect(parsedH1.sourceFilename).toBe('orders.md')

    await app.close()
    await db.close()
  })
})
