import { describe, expect, it } from 'vitest'
import {
  catalogTableDetailSchema,
  catalogTablesResponseSchema,
  catalogTreeResponseSchema,
  openMetadataConfigResponseSchema,
  openMetadataTestResultSchema,
} from '@shared'
import { buildApp } from '../app.js'
import { createDatabase } from '../db/index.js'
import {
  createDefaultMockOmState,
  createMockOpenMetadataFetch,
} from './mockOpenMetadata.js'

describe('OpenMetadata connection center, custom property bootstrap, catalog & PII masking', () => {
  async function setup() {
    const omState = createDefaultMockOmState()
    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({
      db,
      openMetadataFetch: createMockOpenMetadataFetch(omState),
    })
    return { app, db, omState }
  }

  it('persists OpenMetadata config securely without ever returning raw Bot JWT', async () => {
    const { app, db, omState } = await setup()

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com/api/v1/',
        botToken: omState.validAdminToken,
      },
    })
    expect(putRes.statusCode).toBe(200)
    const rawPutText = putRes.body
    expect(rawPutText).not.toContain(omState.validAdminToken)

    const saved = openMetadataConfigResponseSchema.parse(putRes.json())
    expect(saved.configured).toBe(true)
    expect(saved.baseUrl).toBe('https://om.internal.example.com')
    expect(saved.hasToken).toBe(true)
    expect(saved.maskedToken).toContain('••••')

    // Updating URL alone preserves existing encrypted token
    const updateUrlRes = await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om-prod.internal.example.com',
      },
    })
    expect(updateUrlRes.statusCode).toBe(200)
    const updated = openMetadataConfigResponseSchema.parse(updateUrlRes.json())
    expect(updated.hasToken).toBe(true)
    expect(updateUrlRes.body).not.toContain(omState.validAdminToken)

    await app.close()
    await db.close()
  })

  it('verifies read/write permissions and idempotently bootstraps required Custom Properties', async () => {
    const { app, db, omState } = await setup()

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    // First test creates all 8 required custom properties
    const test1 = await app.inject({ method: 'POST', url: '/api/openmetadata/test', payload: {} })
    expect(test1.statusCode).toBe(200)
    const res1 = openMetadataTestResultSchema.parse(test1.json())
    expect(res1.ok).toBe(true)
    expect(res1.readAccess).toBe(true)
    expect(res1.writeAccess).toBe(true)
    expect(res1.serverVersion).toBe('1.6.4')
    expect(res1.customProperties.every((p) => p.status === 'created')).toBe(true)
    const putCallsAfterFirst = omState.customPropertyPutCalls
    expect(putCallsAfterFirst).toBe(8)

    // Second test is 100% idempotent — zero additional PUT calls
    const test2 = await app.inject({ method: 'POST', url: '/api/openmetadata/test', payload: {} })
    const res2 = openMetadataTestResultSchema.parse(test2.json())
    expect(res2.ok).toBe(true)
    expect(res2.customProperties.every((p) => p.status === 'existing')).toBe(true)
    expect(omState.customPropertyPutCalls).toBe(putCallsAfterFirst)

    await app.close()
    await db.close()
  })

  it('reports restricted write access when Bot JWT is read-only', async () => {
    const { app, db, omState } = await setup()

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.readOnlyToken,
      },
    })

    const res = await app.inject({ method: 'POST', url: '/api/openmetadata/test', payload: {} })
    const body = openMetadataTestResultSchema.parse(res.json())
    expect(body.ok).toBe(false)
    expect(body.readAccess).toBe(true)
    expect(body.writeAccess).toBe(false)
    expect(body.customProperties.some((p) => p.status === 'failed')).toBe(true)

    await app.close()
    await db.close()
  })

  it('browses nested domains & service/database/schema hierarchy and paginates/filters tables', async () => {
    const { app, db, omState } = await setup()

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    const treeRes = await app.inject({ method: 'GET', url: '/api/openmetadata/catalog/tree' })
    expect(treeRes.statusCode).toBe(200)
    const tree = catalogTreeResponseSchema.parse(treeRes.json())
    expect(tree.domains.map((d) => d.name)).toContain('Finance')
    const finance = tree.domains.find((d) => d.name === 'Finance')!
    expect(finance.children.map((c) => c.name)).toContain('Lending')
    expect(tree.services.map((s) => s.name)).toEqual(['prod_pg', 'analytics_dw'])
    expect(tree.services[0].databases[0].schemas.map((s) => s.name)).toContain('lending')

    // Paginate limit=2 then fetch next page using `after` cursor
    const page1Res = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?limit=2',
    })
    const page1 = catalogTablesResponseSchema.parse(page1Res.json())
    expect(page1.items).toHaveLength(2)
    expect(page1.total).toBe(3)
    expect(page1.paging.after).toBe('2')

    const page2Res = await app.inject({
      method: 'GET',
      url: `/api/openmetadata/catalog/tables?limit=2&after=${page1.paging.after}`,
    })
    const page2 = catalogTablesResponseSchema.parse(page2Res.json())
    expect(page2.items).toHaveLength(1)
    expect(page2.items[0].tableType).toBe('View')

    // Filter by domain
    const domainRes = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?domain=Finance.Lending',
    })
    const domainTables = catalogTablesResponseSchema.parse(domainRes.json())
    expect(domainTables.items.map((t) => t.name)).toEqual(['loans', 'v_repayment_schedule'])

    // Keyword filter
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?q=customer',
    })
    const searchTables = catalogTablesResponseSchema.parse(searchRes.json())
    expect(searchTables.items.map((t) => t.name)).toEqual(['customers'])

    await app.close()
    await db.close()
  })

  it('returns PK/FK constraints, lineage, tags, low-cardinality enum samples, and strictly masks PII.Sensitive columns', async () => {
    const { app, db, omState } = await setup()

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/openmetadata/catalog/tables/${encodeURIComponent('prod_pg.core_bank.lending.loans')}`,
    })
    expect(detailRes.statusCode).toBe(200)

    // Verify zero raw SSN sample data ever leaves the backend!
    expect(detailRes.body).not.toContain('123-45-6789')
    expect(detailRes.body).not.toContain('987-65-4321')
    expect(detailRes.body).not.toContain('555-66-7777')

    const detail = catalogTableDetailSchema.parse(detailRes.json())
    expect(detail.piiMaskedColumnCount).toBe(1)
    expect(detail.tags.map((t) => t.tagFQN)).toContain('Tier.Tier1')
    expect(detail.tags.map((t) => t.tagFQN)).toContain('BankingGlossary.LoanContract')

    const loanId = detail.columns.find((c) => c.name === 'loan_id')!
    expect(loanId.isPrimaryKey).toBe(true)

    const custId = detail.columns.find((c) => c.name === 'customer_id')!
    expect(custId.isForeignKey).toBe(true)
    expect(custId.foreignKeyTarget).toBe('prod_pg.core_bank.crm.customers.customer_id')

    const status = detail.columns.find((c) => c.name === 'loan_status')!
    expect(status.isPiiSensitive).toBe(false)
    expect(status.sampleValues).toEqual(['ACTIVE', 'DELINQUENT', 'CLOSED'])

    const ssn = detail.columns.find((c) => c.name === 'borrower_ssn')!
    expect(ssn.isPiiSensitive).toBe(true)
    expect(ssn.sampleValues).toEqual([])
    expect(ssn.piiRedactedReason).toContain('PII.Sensitive')

    expect(detail.upstreamLineage).toHaveLength(1)
    expect(detail.upstreamLineage[0].fromEntityFqn).toBe('prod_pg.core_bank.raw.loans_staging')
    expect(detail.downstreamLineage).toHaveLength(1)
    expect(detail.downstreamLineage[0].sqlQuery).toContain('JOIN lending.repayments')

    await app.close()
    await db.close()
  })

  it('supports OpenMetadata 1.8+/2.x plural domains field and rejects singular domain field', async () => {
    const omState = createDefaultMockOmState()
    const baseFetch = createMockOpenMetadataFetch(omState)

    // Simulate OpenMetadata v2.1.1 strict fields validation: rejects `domain`, accepts `domains`
    const omV2Fetch: typeof baseFetch = async (input, init) => {
      const url = new URL(input)
      const fieldsParam = url.searchParams.get('fields') ?? ''
      const fieldNames = fieldsParam.split(',').map((f) => f.trim()).filter(Boolean)
      if (fieldNames.includes('domain')) {
        return new Response(JSON.stringify({ message: 'Invalid field name domain' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      // OpenMetadata v2.1.1 ignores the legacy `domain` query parameter on /tables
      const forwardedUrl = new URL(input)
      if (forwardedUrl.pathname === '/api/v1/tables') {
        forwardedUrl.searchParams.delete('domain')
      }
      const res = await baseFetch(forwardedUrl.toString(), init)
      if (!res.ok) return res
      const data = (await res.json()) as any
      // Convert singular `domain` to plural `domains` array like OpenMetadata 2.x
      const toV2Table = (t: any) => {
        if (!t || typeof t !== 'object' || !t.domain) return t
        const { domain, ...rest } = t
        return { ...rest, domains: [domain] }
      }
      if (Array.isArray(data?.data)) {
        data.data = data.data.map(toV2Table)
      } else if (data?.domain) {
        Object.assign(data, toV2Table(data))
        delete data.domain
      }
      return new Response(JSON.stringify(data), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({ db, openMetadataFetch: omV2Fetch })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?limit=50',
    })
    expect(listRes.statusCode).toBe(200)
    const listed = catalogTablesResponseSchema.parse(listRes.json())
    expect(listed.items).toHaveLength(3)
    expect(listed.items[0].domainFqn).toBe('Finance.Lending')

    // Filtering by parent domain also matches child domains
    const parentDomainRes = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?domain=Finance&limit=50',
    })
    expect(parentDomainRes.statusCode).toBe(200)
    const parentTables = catalogTablesResponseSchema.parse(parentDomainRes.json())
    expect(parentTables.items.map((t) => t.name)).toEqual(['loans', 'v_repayment_schedule'])

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/openmetadata/catalog/tables/${encodeURIComponent('prod_pg.core_bank.lending.loans')}`,
    })
    expect(detailRes.statusCode).toBe(200)
    const detail = catalogTableDetailSchema.parse(detailRes.json())
    expect(detail.domainFqn).toBe('Finance.Lending')

    await app.close()
    await db.close()
  })

  it('falls back to singular domain field on legacy OpenMetadata (<1.8) rejecting domains', async () => {
    const omState = createDefaultMockOmState()
    const baseFetch = createMockOpenMetadataFetch(omState)

    const legacyOmFetch: typeof baseFetch = async (input, init) => {
      const url = new URL(input)
      const fieldsParam = url.searchParams.get('fields') ?? ''
      const fieldNames = fieldsParam.split(',').map((f) => f.trim()).filter(Boolean)
      if (fieldNames.includes('domains')) {
        return new Response(JSON.stringify({ message: 'Invalid field name domains' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return baseFetch(input, init)
    }

    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({ db, openMetadataFetch: legacyOmFetch })

    await app.inject({
      method: 'PUT',
      url: '/api/openmetadata/config',
      payload: {
        baseUrl: 'https://om.internal.example.com',
        botToken: omState.validAdminToken,
      },
    })

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/openmetadata/catalog/tables?limit=50',
    })
    expect(listRes.statusCode).toBe(200)
    expect(catalogTablesResponseSchema.parse(listRes.json()).items).toHaveLength(3)

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/openmetadata/catalog/tables/${encodeURIComponent('prod_pg.core_bank.lending.loans')}`,
    })
    expect(detailRes.statusCode).toBe(200)
    expect(catalogTableDetailSchema.parse(detailRes.json()).domainFqn).toBe('Finance.Lending')

    await app.close()
    await db.close()
  })
})
