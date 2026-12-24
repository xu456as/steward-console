import type { FetchLike } from '../services/openmetadataClient.js'

export interface MockOmTableRecord {
  id: string
  name: string
  fullyQualifiedName: string
  tableType?: string
  description?: string
  service: { name: string; fullyQualifiedName: string }
  database: { name: string; fullyQualifiedName: string }
  databaseSchema: { name: string; fullyQualifiedName: string }
  domain?: { name: string; fullyQualifiedName: string }
  columns: Array<{
    name: string
    fullyQualifiedName?: string
    dataType: string
    dataTypeDisplay?: string
    description?: string
    constraint?: string
    tags?: Array<{ tagFQN: string; source?: string; labelType?: string; state?: string }>
  }>
  tableConstraints?: Array<{
    constraintType: string
    columns: string[]
    referredColumns?: string[]
  }>
  tags?: Array<{ tagFQN: string; source?: string; labelType?: string; state?: string }>
  sampleData?: {
    columns: string[]
    rows: unknown[][]
  }
}

export interface MockOmGlossary {
  id: string
  name: string
  fullyQualifiedName: string
  displayName?: string
  description?: string
  reviewers?: Array<{ id: string; name: string }>
  extension?: Record<string, unknown>
}

export interface MockOmGlossaryTerm {
  id: string
  name: string
  fullyQualifiedName: string
  displayName?: string
  glossary: string
  glossaryId: string
  description: string
  synonyms: string[]
  relatedTerms: string[]
  tags: Array<{ tagFQN: string; source?: string }>
  extension?: Record<string, unknown>
  status: string
}

export interface MockOmMetric {
  id: string
  name: string
  fullyQualifiedName: string
  displayName?: string
  description: string
  metricExpression?: { language?: string; code?: string }
  unitOfMeasurement?: string
  granularity?: string
  extension?: Record<string, unknown>
}

export interface MockOpenMetadataState {
  version: string
  validAdminToken: string
  readOnlyToken: string
  types: Record<string, { id: string; name: string; customProperties: Array<{ name: string; description?: string }> }>
  customPropertyPutCalls: number
  glossaries: Map<string, MockOmGlossary>
  glossaryTerms: Map<string, MockOmGlossaryTerm>
  metrics: Map<string, MockOmMetric>
  metricLineageEdges: Array<{ fromId: string; toId: string; sqlQuery?: string }>
  hardDeletedTermIds: string[]
  hardDeletedMetricIds: string[]
  glossaryReviewersEnabled: boolean
  failOnceOnPathSubstring: string | null
  domains: Array<{
    id: string
    name: string
    fullyQualifiedName: string
    description: string
    domainType: string
    parent?: { id: string; fullyQualifiedName: string }
  }>
  services: Array<{ id: string; name: string; fullyQualifiedName: string; serviceType: string }>
  databases: Array<{
    id: string
    name: string
    fullyQualifiedName: string
    service: { name: string; fullyQualifiedName: string }
  }>
  schemas: Array<{
    id: string
    name: string
    fullyQualifiedName: string
    service: { name: string }
    database: { name: string; fullyQualifiedName: string }
  }>
  tables: MockOmTableRecord[]
  lineageByFqn: Record<
    string,
    {
      nodes: Array<{ id: string; fullyQualifiedName: string; name: string }>
      upstreamEdges: Array<{
        fromEntity: string
        toEntity: string
        lineageDetails?: { sqlQuery?: string; columnsLineage?: Array<{ fromColumns: string[]; toColumn: string }> }
      }>
      downstreamEdges: Array<{
        fromEntity: string
        toEntity: string
        lineageDetails?: { sqlQuery?: string; columnsLineage?: Array<{ fromColumns: string[]; toColumn: string }> }
      }>
    }
  >
}

export function createDefaultMockOmState(): MockOpenMetadataState {
  return {
    version: '1.6.4',
    validAdminToken: 'eyJ-admin-bot-jwt-secret-9999',
    readOnlyToken: 'eyJ-readonly-jwt-1111',
    customPropertyPutCalls: 0,
    glossaries: new Map(),
    glossaryTerms: new Map(),
    metrics: new Map(),
    metricLineageEdges: [],
    hardDeletedTermIds: [],
    hardDeletedMetricIds: [],
    glossaryReviewersEnabled: false,
    failOnceOnPathSubstring: null,
    types: {
      string: { id: 'type-string', name: 'string', customProperties: [] },
      glossary: { id: 'type-glossary', name: 'glossary', customProperties: [] },
      glossaryTerm: { id: 'type-glossary-term', name: 'glossaryTerm', customProperties: [] },
      metric: { id: 'type-metric', name: 'metric', customProperties: [] },
      table: { id: 'type-table', name: 'table', customProperties: [] },
    },
    domains: [
      {
        id: 'dom-finance',
        name: 'Finance',
        fullyQualifiedName: 'Finance',
        description: 'Core banking and lending domain',
        domainType: 'Aggregate',
      },
      {
        id: 'dom-lending',
        name: 'Lending',
        fullyQualifiedName: 'Finance.Lending',
        description: 'Retail and commercial loan lifecycle',
        domainType: 'Consumer-aligned',
        parent: { id: 'dom-finance', fullyQualifiedName: 'Finance' },
      },
      {
        id: 'dom-crm',
        name: 'Customer',
        fullyQualifiedName: 'Customer',
        description: 'Customer master data',
        domainType: 'Source-aligned',
      },
    ],
    services: [
      { id: 'svc-pg', name: 'prod_pg', fullyQualifiedName: 'prod_pg', serviceType: 'Postgres' },
      { id: 'svc-dw', name: 'analytics_dw', fullyQualifiedName: 'analytics_dw', serviceType: 'Snowflake' },
    ],
    databases: [
      {
        id: 'db-core',
        name: 'core_bank',
        fullyQualifiedName: 'prod_pg.core_bank',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
      },
      {
        id: 'db-mart',
        name: 'risk_mart',
        fullyQualifiedName: 'analytics_dw.risk_mart',
        service: { name: 'analytics_dw', fullyQualifiedName: 'analytics_dw' },
      },
    ],
    schemas: [
      {
        id: 'sch-lending',
        name: 'lending',
        fullyQualifiedName: 'prod_pg.core_bank.lending',
        service: { name: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
      },
      {
        id: 'sch-crm',
        name: 'crm',
        fullyQualifiedName: 'prod_pg.core_bank.crm',
        service: { name: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
      },
      {
        id: 'sch-mart',
        name: 'mart',
        fullyQualifiedName: 'analytics_dw.risk_mart.mart',
        service: { name: 'analytics_dw' },
        database: { name: 'risk_mart', fullyQualifiedName: 'analytics_dw.risk_mart' },
      },
    ],
    tables: [
      {
        id: 'tbl-loans',
        name: 'loans',
        fullyQualifiedName: 'prod_pg.core_bank.lending.loans',
        tableType: 'Regular',
        description: 'Active and historical loan contracts',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'lending', fullyQualifiedName: 'prod_pg.core_bank.lending' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        tags: [
          { tagFQN: 'Tier.Tier1', source: 'Classification' },
          { tagFQN: 'BankingGlossary.LoanContract', source: 'Glossary' },
        ],
        tableConstraints: [
          { constraintType: 'PRIMARY_KEY', columns: ['loan_id'] },
          {
            constraintType: 'FOREIGN_KEY',
            columns: ['customer_id'],
            referredColumns: ['prod_pg.core_bank.crm.customers.customer_id'],
          },
        ],
        columns: [
          { name: 'loan_id', dataType: 'VARCHAR', description: 'Unique loan identifier', constraint: 'PRIMARY_KEY' },
          { name: 'customer_id', dataType: 'VARCHAR', description: 'Borrower customer ID' },
          { name: 'loan_status', dataType: 'VARCHAR', description: 'Lifecycle status of loan' },
          { name: 'principal_amount', dataType: 'DECIMAL', description: 'Original principal in USD' },
          { name: 'overdue_days', dataType: 'INT', description: 'Days past due' },
          {
            name: 'borrower_ssn',
            dataType: 'VARCHAR',
            description: 'National SSN of borrower',
            tags: [{ tagFQN: 'PII.Sensitive', source: 'Classification' }],
          },
        ],
        sampleData: {
          columns: ['loan_id', 'customer_id', 'loan_status', 'principal_amount', 'overdue_days', 'borrower_ssn'],
          rows: [
            ['LN-001', 'CUST-1', 'ACTIVE', 50000, 0, '123-45-6789'],
            ['LN-002', 'CUST-2', 'DELINQUENT', 120000, 45, '987-65-4321'],
            ['LN-003', 'CUST-3', 'CLOSED', 30000, 0, '555-66-7777'],
          ],
        },
      },
      {
        id: 'tbl-customers',
        name: 'customers',
        fullyQualifiedName: 'prod_pg.core_bank.crm.customers',
        tableType: 'Regular',
        description: 'Master customer directory across channels',
        service: { name: 'prod_pg', fullyQualifiedName: 'prod_pg' },
        database: { name: 'core_bank', fullyQualifiedName: 'prod_pg.core_bank' },
        databaseSchema: { name: 'crm', fullyQualifiedName: 'prod_pg.core_bank.crm' },
        domain: { name: 'Customer', fullyQualifiedName: 'Customer' },
        tags: [{ tagFQN: 'Tier.Tier1', source: 'Classification' }],
        tableConstraints: [{ constraintType: 'PRIMARY_KEY', columns: ['customer_id'] }],
        columns: [
          { name: 'customer_id', dataType: 'VARCHAR', description: 'Unique customer key', constraint: 'PRIMARY_KEY' },
          { name: 'full_name', dataType: 'VARCHAR', description: 'Legal customer name' },
          {
            name: 'email',
            dataType: 'VARCHAR',
            description: 'Contact email address',
            tags: [{ tagFQN: 'PII.Sensitive', source: 'Classification' }],
          },
          { name: 'segment', dataType: 'VARCHAR', description: 'Customer business segment' },
        ],
        sampleData: {
          columns: ['customer_id', 'full_name', 'email', 'segment'],
          rows: [
            ['CUST-1', 'Alice Chen', 'alice@secret.example.com', 'RETAIL'],
            ['CUST-2', 'Bob Wang', 'bob@secret.example.com', 'SME'],
            ['CUST-3', 'Carol Lin', 'carol@secret.example.com', 'RETAIL'],
          ],
        },
      },
      {
        id: 'tbl-repayments',
        name: 'v_repayment_schedule',
        fullyQualifiedName: 'analytics_dw.risk_mart.mart.v_repayment_schedule',
        tableType: 'View',
        description: 'Analytical view of scheduled and actual loan repayments',
        service: { name: 'analytics_dw', fullyQualifiedName: 'analytics_dw' },
        database: { name: 'risk_mart', fullyQualifiedName: 'analytics_dw.risk_mart' },
        databaseSchema: { name: 'mart', fullyQualifiedName: 'analytics_dw.risk_mart.mart' },
        domain: { name: 'Lending', fullyQualifiedName: 'Finance.Lending' },
        tags: [],
        tableConstraints: [{ constraintType: 'PRIMARY_KEY', columns: ['repayment_id'] }],
        columns: [
          { name: 'repayment_id', dataType: 'VARCHAR', constraint: 'PRIMARY_KEY' },
          { name: 'loan_id', dataType: 'VARCHAR' },
          { name: 'paid_amount', dataType: 'DECIMAL' },
          { name: 'payment_status', dataType: 'VARCHAR' },
        ],
        sampleData: {
          columns: ['repayment_id', 'loan_id', 'paid_amount', 'payment_status'],
          rows: [
            ['RP-1', 'LN-001', 1500, 'PAID'],
            ['RP-2', 'LN-002', 0, 'OVERDUE'],
          ],
        },
      },
    ],
    lineageByFqn: {
      'prod_pg.core_bank.lending.loans': {
        nodes: [
          { id: 'tbl-raw-loans', fullyQualifiedName: 'prod_pg.core_bank.raw.loans_staging', name: 'loans_staging' },
          {
            id: 'tbl-repayments',
            fullyQualifiedName: 'analytics_dw.risk_mart.mart.v_repayment_schedule',
            name: 'v_repayment_schedule',
          },
        ],
        upstreamEdges: [
          {
            fromEntity: 'tbl-raw-loans',
            toEntity: 'tbl-loans',
            lineageDetails: {
              sqlQuery: 'INSERT INTO lending.loans SELECT * FROM raw.loans_staging',
              columnsLineage: [
                { fromColumns: ['prod_pg.core_bank.raw.loans_staging.loan_id'], toColumn: 'loan_id' },
              ],
            },
          },
        ],
        downstreamEdges: [
          {
            fromEntity: 'tbl-loans',
            toEntity: 'tbl-repayments',
            lineageDetails: {
              sqlQuery:
                'SELECT r.repayment_id, l.loan_id FROM lending.loans l JOIN lending.repayments r ON l.loan_id = r.loan_id',
            },
          },
        ],
      },
    },
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function createMockOpenMetadataFetch(state: MockOpenMetadataState): FetchLike {
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const authHeader = new Headers(init?.headers).get('Authorization') ?? ''
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()

    if (token !== state.validAdminToken && token !== state.readOnlyToken) {
      return jsonResponse({ message: 'Unauthorized Bot JWT' }, 401)
    }

    const isAdmin = token === state.validAdminToken
    const pathname = url.pathname

    if (state.failOnceOnPathSubstring && pathname.includes(state.failOnceOnPathSubstring)) {
      state.failOnceOnPathSubstring = null
      return jsonResponse({ message: `Simulated transient failure on ${pathname}` }, 500)
    }

    if (method === 'GET' && pathname === '/api/v1/system/version') {
      return jsonResponse({ version: state.version })
    }

    if (method === 'GET' && pathname.startsWith('/api/v1/metadata/types/name/')) {
      const typeName = decodeURIComponent(pathname.slice('/api/v1/metadata/types/name/'.length))
      const found = state.types[typeName]
      if (!found) return jsonResponse({ message: `Type ${typeName} not found` }, 404)
      return jsonResponse(found)
    }

    if (method === 'PUT' && pathname.startsWith('/api/v1/metadata/types/')) {
      if (!isAdmin) {
        return jsonResponse({ message: 'Forbidden: Bot lacks EditCustomFields permission' }, 403)
      }
      const typeId = decodeURIComponent(pathname.slice('/api/v1/metadata/types/'.length))
      const target = Object.values(state.types).find((t) => t.id === typeId)
      if (!target) return jsonResponse({ message: 'Type not found' }, 404)
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string; description?: string }
      state.customPropertyPutCalls += 1
      if (!target.customProperties.some((p) => p.name === body.name)) {
        target.customProperties.push({ name: body.name, description: body.description })
      }
      return jsonResponse(target)
    }

    if (method === 'GET' && pathname === '/api/v1/domains') {
      return jsonResponse({ data: state.domains, paging: { total: state.domains.length } })
    }

    if (method === 'GET' && pathname === '/api/v1/services/databaseServices') {
      return jsonResponse({ data: state.services, paging: { total: state.services.length } })
    }

    if (method === 'GET' && pathname === '/api/v1/databases') {
      return jsonResponse({ data: state.databases, paging: { total: state.databases.length } })
    }

    if (method === 'GET' && pathname === '/api/v1/databaseSchemas') {
      return jsonResponse({ data: state.schemas, paging: { total: state.schemas.length } })
    }

    if (method === 'GET' && pathname === '/api/v1/tables') {
      let list = [...state.tables]
      const domain = url.searchParams.get('domain')
      const database = url.searchParams.get('database')
      const schema = url.searchParams.get('databaseSchema')
      const limit = Number.parseInt(url.searchParams.get('limit') ?? '50', 10)
      const after = url.searchParams.get('after')

      if (domain) {
        list = list.filter(
          (t) =>
            t.domain?.fullyQualifiedName.toLowerCase() === domain.toLowerCase() ||
            t.domain?.name.toLowerCase() === domain.toLowerCase(),
        )
      }
      if (database) {
        list = list.filter((t) => t.database.fullyQualifiedName === database)
      }
      if (schema) {
        list = list.filter((t) => t.databaseSchema.fullyQualifiedName === schema)
      }

      const startIdx = after ? Number.parseInt(after, 10) : 0
      const page = list.slice(startIdx, startIdx + limit)
      const nextAfter = startIdx + limit < list.length ? String(startIdx + limit) : undefined

      return jsonResponse({
        data: page,
        paging: {
          total: list.length,
          ...(nextAfter ? { after: nextAfter } : {}),
        },
      })
    }

    if (method === 'GET' && pathname.startsWith('/api/v1/tables/name/')) {
      const fqn = decodeURIComponent(pathname.slice('/api/v1/tables/name/'.length))
      const found = state.tables.find((t) => t.fullyQualifiedName === fqn)
      if (!found) return jsonResponse({ message: `Table ${fqn} not found` }, 404)
      return jsonResponse(found)
    }

    if (method === 'GET' && pathname.startsWith('/api/v1/lineage/table/name/')) {
      const fqn = decodeURIComponent(pathname.slice('/api/v1/lineage/table/name/'.length))
      const lineage = state.lineageByFqn[fqn] ?? {
        nodes: [],
        upstreamEdges: [],
        downstreamEdges: [],
      }
      return jsonResponse(lineage)
    }

    // --- Glossary CRUD ---
    if (method === 'PUT' && pathname === '/api/v1/glossaries') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        name: string
        displayName?: string
        description?: string
        extension?: Record<string, unknown>
      }
      const existing = state.glossaries.get(body.name)
      const record: MockOmGlossary = {
        id: existing?.id ?? `gls_${body.name}`,
        name: body.name,
        fullyQualifiedName: body.name,
        displayName: body.displayName ?? body.name,
        description: body.description ?? '',
        reviewers: state.glossaryReviewersEnabled ? [{ id: 'rev_1', name: 'Data Governance Lead' }] : [],
        extension: body.extension,
      }
      state.glossaries.set(body.name, record)
      return jsonResponse(record)
    }

    if (method === 'GET' && pathname.startsWith('/api/v1/glossaries/name/')) {
      const fqn = decodeURIComponent(pathname.slice('/api/v1/glossaries/name/'.length))
      const found = state.glossaries.get(fqn)
      if (!found) return jsonResponse({ message: `Glossary ${fqn} not found` }, 404)
      return jsonResponse(found)
    }

    // --- GlossaryTerms CRUD ---
    if (method === 'PUT' && pathname === '/api/v1/glossaryTerms') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        name: string
        displayName?: string
        glossary: string
        description?: string
        synonyms?: string[]
        relatedTerms?: string[]
        tags?: Array<{ tagFQN: string; source?: string }>
        extension?: Record<string, unknown>
      }
      const glossary = state.glossaries.get(body.glossary)
      const fqn = `${body.glossary}.${body.name}`
      const existing = state.glossaryTerms.get(fqn)
      const record: MockOmGlossaryTerm = {
        id: existing?.id ?? `gt_${fqn.replace(/[^a-zA-Z0-9_]/g, '_')}`,
        name: body.name,
        fullyQualifiedName: fqn,
        displayName: body.displayName ?? body.name,
        glossary: body.glossary,
        glossaryId: glossary?.id ?? `gls_${body.glossary}`,
        description: body.description ?? '',
        synonyms: body.synonyms ?? [],
        relatedTerms: body.relatedTerms ?? [],
        tags: body.tags ?? [],
        extension: body.extension,
        status: state.glossaryReviewersEnabled ? 'In Review' : 'Approved',
      }
      state.glossaryTerms.set(fqn, record)
      return jsonResponse(record)
    }

    if (method === 'GET' && pathname === '/api/v1/glossaryTerms') {
      const glossaryParam = url.searchParams.get('glossary')
      const list = Array.from(state.glossaryTerms.values()).filter((t) =>
        glossaryParam ? t.glossaryId === glossaryParam || t.glossary === glossaryParam : true,
      )
      return jsonResponse({ data: list, paging: { total: list.length } })
    }

    if (method === 'GET' && pathname.startsWith('/api/v1/glossaryTerms/name/')) {
      const fqn = decodeURIComponent(pathname.slice('/api/v1/glossaryTerms/name/'.length))
      const found = state.glossaryTerms.get(fqn)
      if (!found) return jsonResponse({ message: `GlossaryTerm ${fqn} not found` }, 404)
      return jsonResponse(found)
    }

    if (method === 'DELETE' && pathname.startsWith('/api/v1/glossaryTerms/')) {
      const id = decodeURIComponent(pathname.slice('/api/v1/glossaryTerms/'.length))
      const hardDelete = url.searchParams.get('hardDelete') === 'true'
      for (const [fqn, term] of state.glossaryTerms.entries()) {
        if (term.id === id) {
          state.glossaryTerms.delete(fqn)
          if (hardDelete) state.hardDeletedTermIds.push(id)
          return jsonResponse({ deleted: true, hardDelete })
        }
      }
      return jsonResponse({ message: 'GlossaryTerm not found' }, 404)
    }

    // --- Metrics CRUD ---
    if (method === 'PUT' && pathname === '/api/v1/metrics') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        name: string
        displayName?: string
        description?: string
        metricExpression?: { language?: string; code?: string }
        unitOfMeasurement?: string
        granularity?: string
        extension?: Record<string, unknown>
      }
      const existing = state.metrics.get(body.name)
      const record: MockOmMetric = {
        id: existing?.id ?? `met_${body.name}`,
        name: body.name,
        fullyQualifiedName: body.name,
        displayName: body.displayName ?? body.name,
        description: body.description ?? '',
        metricExpression: body.metricExpression,
        unitOfMeasurement: body.unitOfMeasurement,
        granularity: body.granularity,
        extension: body.extension,
      }
      state.metrics.set(body.name, record)
      return jsonResponse(record)
    }

    if (method === 'GET' && pathname === '/api/v1/metrics') {
      const list = Array.from(state.metrics.values())
      return jsonResponse({ data: list, paging: { total: list.length } })
    }

    if (method === 'DELETE' && pathname.startsWith('/api/v1/metrics/')) {
      const id = decodeURIComponent(pathname.slice('/api/v1/metrics/'.length))
      const hardDelete = url.searchParams.get('hardDelete') === 'true'
      for (const [fqn, metric] of state.metrics.entries()) {
        if (metric.id === id) {
          state.metrics.delete(fqn)
          if (hardDelete) state.hardDeletedMetricIds.push(id)
          return jsonResponse({ deleted: true, hardDelete })
        }
      }
      return jsonResponse({ message: 'Metric not found' }, 404)
    }

    // --- Lineage PUT ---
    if (method === 'PUT' && pathname === '/api/v1/lineage') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        edge: { fromEntity: { id: string }; toEntity: { id: string }; lineageDetails?: { sqlQuery?: string } }
      }
      const exists = state.metricLineageEdges.some(
        (e) => e.fromId === body.edge.fromEntity.id && e.toId === body.edge.toEntity.id,
      )
      if (!exists) {
        state.metricLineageEdges.push({
          fromId: body.edge.fromEntity.id,
          toId: body.edge.toEntity.id,
          sqlQuery: body.edge.lineageDetails?.sqlQuery,
        })
      }
      return jsonResponse({ ok: true })
    }

    // --- Table JSON Patch (tags + column tags) ---
    if (method === 'PATCH' && pathname.startsWith('/api/v1/tables/')) {
      const id = decodeURIComponent(pathname.slice('/api/v1/tables/'.length))
      const tbl = state.tables.find((t) => t.id === id)
      if (!tbl) return jsonResponse({ message: `Table ${id} not found` }, 404)
      const ops = JSON.parse(String(init?.body ?? '[]')) as Array<{
        op: string
        path: string
        value: Array<{ tagFQN: string; source?: string; labelType?: string; state?: string }>
      }>
      for (const op of ops) {
        if (op.path === '/tags') {
          tbl.tags = op.value
        } else {
          const m = op.path.match(/^\/columns\/(\d+)\/tags$/)
          if (m) {
            const idx = Number.parseInt(m[1], 10)
            if (tbl.columns[idx]) {
              tbl.columns[idx].tags = op.value
            }
          }
        }
      }
      return jsonResponse(tbl)
    }

    return jsonResponse({ message: `Unhandled mock route: ${method} ${pathname}` }, 404)
  }
}
