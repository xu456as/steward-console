import type {
  CatalogColumnDetail,
  CatalogDomainNode,
  CatalogLineageEdge,
  CatalogServiceNode,
  CatalogTableDetail,
  CatalogTableSummary,
  CatalogTablesResponse,
  CatalogTagLabel,
  CustomPropertyBootstrapItem,
  OpenMetadataTestResult,
} from '@shared'

export const REQUIRED_CUSTOM_PROPERTIES: Array<{
  entityType: 'glossary' | 'glossaryTerm' | 'metric' | 'table'
  propertyName: string
  description: string
}> = [
  {
    entityType: 'glossary',
    propertyName: 'ontologyVersion',
    description: 'Active sealed ontology version number published by Steward Console.',
  },
  {
    entityType: 'glossary',
    propertyName: 'ontologyWorkspaceId',
    description: 'Steward Console workspace identifier owning this managed ontology glossary.',
  },
  {
    entityType: 'glossaryTerm',
    propertyName: 'ontologyVersion',
    description: 'Ontology version associated with this managed GlossaryTerm.',
  },
  {
    entityType: 'glossaryTerm',
    propertyName: 'bindingSpecJson',
    description: 'Machine-readable JSON contract binding this Object/Rule to physical tables and columns.',
  },
  {
    entityType: 'glossaryTerm',
    propertyName: 'joinSpecJson',
    description: 'Machine-readable JSON contract describing LinkType FK or bridge-table JOIN ON paths.',
  },
  {
    entityType: 'metric',
    propertyName: 'ontologyVersion',
    description: 'Ontology version associated with this managed Metric.',
  },
  {
    entityType: 'metric',
    propertyName: 'bindingSpecJson',
    description: 'Machine-readable JSON contract listing source tables, columns, and metric SQL expression.',
  },
  {
    entityType: 'table',
    propertyName: 'ontologyVersion',
    description: 'Latest Steward Console ontology version referencing this physical table.',
  },
]

const SENSITIVE_TAG_PATTERNS = [
  /^pii\./i,
  /^pii$/i,
  /sensitive/i,
  /personaldata/i,
  /confidential/i,
  /secret/i,
  /^pci\./i,
  /^hipaa\./i,
]

export function findSensitiveTag(tags: CatalogTagLabel[]): string | null {
  for (const tag of tags) {
    const fqn = tag.tagFQN || ''
    if (SENSITIVE_TAG_PATTERNS.some((pattern) => pattern.test(fqn))) {
      return fqn
    }
  }
  return null
}

export function normalizeBaseUrl(rawUrl: string): string {
  let trimmed = rawUrl.trim().replace(/\/+$/, '')
  if (trimmed.endsWith('/api/v1')) {
    trimmed = trimmed.slice(0, -'/api/v1'.length)
  } else if (trimmed.endsWith('/api')) {
    trimmed = trimmed.slice(0, -'/api'.length)
  }
  return trimmed
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface OpenMetadataClientOptions {
  baseUrl: string
  botToken: string
  fetchImpl?: FetchLike
}

export interface TableQueryOptions {
  q?: string
  domain?: string
  service?: string
  database?: string
  schema?: string
  limit?: number
  after?: string
}

interface RawOmTag {
  tagFQN?: string
  name?: string
  description?: string
  source?: string
  labelType?: string
  state?: string
}

interface RawOmColumn {
  name: string
  fullyQualifiedName?: string
  dataType?: string
  dataTypeDisplay?: string
  description?: string
  constraint?: string
  tags?: RawOmTag[]
  profile?: {
    distinctCount?: number
  }
}

interface RawOmTableConstraint {
  constraintType?: string
  columns?: string[]
  referredColumns?: string[]
}

interface RawOmTable {
  id: string
  name: string
  fullyQualifiedName: string
  tableType?: string
  description?: string
  service?: { name?: string; fullyQualifiedName?: string }
  database?: { name?: string; fullyQualifiedName?: string }
  databaseSchema?: { name?: string; fullyQualifiedName?: string }
  domain?: { name?: string; fullyQualifiedName?: string }
  domains?: Array<{ name?: string; fullyQualifiedName?: string }>
  columns?: RawOmColumn[]
  tableConstraints?: RawOmTableConstraint[]
  tags?: RawOmTag[]
  sampleData?: {
    columns?: string[]
    rows?: unknown[][]
  }
  updatedAt?: number | string
}

export class OpenMetadataHttpError extends Error {
  status: number
  body: string

  constructor(message: string, status: number, body = '') {
    super(message)
    this.name = 'OpenMetadataHttpError'
    this.status = status
    this.body = body
  }
}

function normalizeTags(rawTags?: RawOmTag[]): CatalogTagLabel[] {
  if (!Array.isArray(rawTags)) return []
  return rawTags
    .filter((t) => Boolean(t?.tagFQN))
    .map((t) => ({
      tagFQN: String(t.tagFQN),
      name: t.name,
      description: t.description,
      source: t.source === 'Glossary' ? 'Glossary' : 'Classification',
      labelType: t.labelType,
      state: t.state,
    }))
}

function parseTableFqnParts(table: RawOmTable): {
  serviceName: string
  databaseName: string
  schemaName: string
} {
  const parts = table.fullyQualifiedName.split('.')
  return {
    serviceName: table.service?.name ?? parts[0] ?? 'default',
    databaseName: table.database?.name ?? parts[1] ?? 'default',
    schemaName: table.databaseSchema?.name ?? parts[2] ?? 'public',
  }
}

function extractDomainRefs(table: RawOmTable): Array<{ fqn: string | null; name: string | null }> {
  const rawRefs = [
    ...(Array.isArray(table.domains) ? table.domains : []),
    ...(table.domain ? [table.domain] : []),
  ]
  return rawRefs
    .filter(Boolean)
    .map((ref) => ({
      fqn: ref.fullyQualifiedName ?? ref.name ?? null,
      name: ref.name ?? ref.fullyQualifiedName ?? null,
    }))
}

function extractDomainRef(table: RawOmTable): { fqn: string | null; name: string | null } {
  return extractDomainRefs(table)[0] ?? { fqn: null, name: null }
}

function tableMatchesDomain(table: RawOmTable, targetDomain: string): boolean {
  const target = targetDomain.trim().toLowerCase()
  if (!target) return true
  const prefix = `${target}.`
  return extractDomainRefs(table).some((ref) => {
    const fqn = ref.fqn?.toLowerCase()
    const name = ref.name?.toLowerCase()
    return fqn === target || (fqn ? fqn.startsWith(prefix) : false) || name === target
  })
}

function extractLowCardinalitySamples(
  colName: string,
  sampleData?: { columns?: string[]; rows?: unknown[][] },
  maxDistinct = 25,
  maxReturned = 12,
): { values: string[]; distinctCount: number | null } {
  if (!sampleData?.columns || !Array.isArray(sampleData.rows)) {
    return { values: [], distinctCount: null }
  }
  const colIdx = sampleData.columns.findIndex(
    (c) => c.toLowerCase() === colName.toLowerCase(),
  )
  if (colIdx < 0) return { values: [], distinctCount: null }

  const unique = new Set<string>()
  for (const row of sampleData.rows) {
    if (!Array.isArray(row) || colIdx >= row.length) continue
    const cell = row[colIdx]
    if (cell === null || cell === undefined || cell === '') continue
    const str = typeof cell === 'object' ? JSON.stringify(cell) : String(cell)
    unique.add(str)
  }

  if (unique.size === 0) return { values: [], distinctCount: 0 }
  if (unique.size > maxDistinct) {
    return { values: [], distinctCount: unique.size }
  }
  return {
    values: Array.from(unique).slice(0, maxReturned),
    distinctCount: unique.size,
  }
}

export class OpenMetadataClient {
  readonly baseUrl: string
  private readonly botToken: string
  private readonly fetchImpl: FetchLike

  constructor(options: OpenMetadataClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.botToken = options.botToken.trim()
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async requestJson<T>(
    apiPath: string,
    init?: RequestInit & { contentType?: string },
  ): Promise<T> {
    const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`
    const url = `${this.baseUrl}/api/v1${normalizedPath}`
    const headers = new Headers(init?.headers)
    if (this.botToken) {
      headers.set('Authorization', `Bearer ${this.botToken}`)
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json')
    }
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', init.contentType ?? 'application/json')
    }

    let response: Response
    try {
      response = await this.fetchImpl(url, {
        ...init,
        headers,
      })
    } catch (error) {
      throw new OpenMetadataHttpError(
        `Unable to reach OpenMetadata at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
        0,
      )
    }

    const rawText = await response.text()
    if (!response.ok) {
      let detail = `OpenMetadata API ${response.status} on ${normalizedPath}`
      try {
        const parsed = JSON.parse(rawText) as { message?: string; reason?: string }
        if (parsed.message) detail = parsed.message
      } catch {
        if (rawText.trim()) detail = `${detail}: ${rawText.slice(0, 200)}`
      }
      throw new OpenMetadataHttpError(detail, response.status, rawText)
    }

    if (!rawText.trim()) {
      return undefined as T
    }
    return JSON.parse(rawText) as T
  }

  async testAndBootstrap(): Promise<OpenMetadataTestResult> {
    const checkedAt = new Date().toISOString()
    let serverVersion: string | undefined
    let readAccess = false
    let writeAccess = true
    const customProperties: CustomPropertyBootstrapItem[] = []

    try {
      const versionPayload = await this.requestJson<{ version?: string }>('/system/version')
      serverVersion = versionPayload?.version
      await this.requestJson('/tables?limit=1')
      readAccess = true
    } catch (error) {
      return {
        ok: false,
        readAccess: false,
        writeAccess: false,
        message: error instanceof Error ? error.message : 'Failed to connect to OpenMetadata.',
        checkedAt,
        customProperties: [],
      }
    }

    // Look up the string property type reference for custom property registration.
    let stringTypeRef: { id: string; type: 'type'; name: string }
    try {
      const stringType = await this.requestJson<{ id: string; name?: string }>(
        '/metadata/types/name/string',
      )
      stringTypeRef = {
        id: stringType.id,
        type: 'type',
        name: stringType.name ?? 'string',
      }
    } catch (error) {
      return {
        ok: false,
        serverVersion,
        readAccess,
        writeAccess: false,
        message: `Connected (read-only), but failed to look up OpenMetadata string property type: ${error instanceof Error ? error.message : String(error)}`,
        checkedAt,
        customProperties: [],
      }
    }

    // Group required properties by entityType so we make minimal idempotent calls.
    const byEntity = new Map<
      'glossary' | 'glossaryTerm' | 'metric' | 'table',
      Array<{ propertyName: string; description: string }>
    >()
    for (const req of REQUIRED_CUSTOM_PROPERTIES) {
      const list = byEntity.get(req.entityType) ?? []
      list.push({ propertyName: req.propertyName, description: req.description })
      byEntity.set(req.entityType, list)
    }

    for (const [entityType, props] of byEntity.entries()) {
      try {
        const typeDef = await this.requestJson<{
          id: string
          customProperties?: Array<{ name: string }>
        }>(`/metadata/types/name/${encodeURIComponent(entityType)}?fields=customProperties`)

        const existingNames = new Set((typeDef.customProperties ?? []).map((p) => p.name))

        for (const prop of props) {
          if (existingNames.has(prop.propertyName)) {
            customProperties.push({
              entityType,
              propertyName: prop.propertyName,
              propertyType: 'string',
              status: 'existing',
            })
            continue
          }

          try {
            await this.requestJson(`/metadata/types/${encodeURIComponent(typeDef.id)}`, {
              method: 'PUT',
              body: JSON.stringify({
                name: prop.propertyName,
                description: prop.description,
                propertyType: stringTypeRef,
              }),
            })
            customProperties.push({
              entityType,
              propertyName: prop.propertyName,
              propertyType: 'string',
              status: 'created',
            })
          } catch (error) {
            if (error instanceof OpenMetadataHttpError && (error.status === 401 || error.status === 403)) {
              writeAccess = false
            }
            customProperties.push({
              entityType,
              propertyName: prop.propertyName,
              propertyType: 'string',
              status: 'failed',
              message: error instanceof Error ? error.message : String(error),
            })
          }
        }
      } catch (error) {
        if (error instanceof OpenMetadataHttpError && (error.status === 401 || error.status === 403)) {
          writeAccess = false
        }
        for (const prop of props) {
          customProperties.push({
            entityType,
            propertyName: prop.propertyName,
            propertyType: 'string',
            status: 'failed',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
    }

    const failedCount = customProperties.filter((p) => p.status === 'failed').length
    const createdCount = customProperties.filter((p) => p.status === 'created').length
    const existingCount = customProperties.filter((p) => p.status === 'existing').length

    return {
      ok: readAccess && writeAccess && failedCount === 0,
      serverVersion,
      readAccess,
      writeAccess: writeAccess && failedCount === 0,
      message:
        failedCount === 0
          ? `Connected to OpenMetadata${serverVersion ? ` v${serverVersion}` : ''}. Custom Properties ready (${createdCount} created, ${existingCount} existing).`
          : `Connected with read access, but ${failedCount} Custom Property check(s) failed. Verify Bot JWT has EditCustomFields permissions.`,
      checkedAt,
      customProperties,
    }
  }

  async listDomains(): Promise<CatalogDomainNode[]> {
    const res = await this.requestJson<{
      data?: Array<{
        id: string
        name: string
        fullyQualifiedName?: string
        description?: string
        domainType?: string
        parent?: { id?: string; fullyQualifiedName?: string }
      }>
    }>('/domains?limit=100')

    const items = res.data ?? []
    const nodeMap = new Map<string, CatalogDomainNode>()
    for (const item of items) {
      nodeMap.set(item.id, {
        id: item.id,
        name: item.name,
        fullyQualifiedName: item.fullyQualifiedName ?? item.name,
        description: item.description ?? '',
        domainType: item.domainType ?? 'Aggregate',
        children: [],
      })
    }

    const roots: CatalogDomainNode[] = []
    for (const item of items) {
      const node = nodeMap.get(item.id)!
      const parentId = item.parent?.id
      if (parentId && nodeMap.has(parentId)) {
        nodeMap.get(parentId)!.children.push(node)
      } else {
        roots.push(node)
      }
    }
    return roots
  }

  async listHierarchy(): Promise<CatalogServiceNode[]> {
    const [servicesRes, databasesRes, schemasRes] = await Promise.all([
      this.requestJson<{
        data?: Array<{ id: string; name: string; fullyQualifiedName?: string; serviceType?: string }>
      }>('/services/databaseServices?limit=100'),
      this.requestJson<{
        data?: Array<{
          id: string
          name: string
          fullyQualifiedName?: string
          service?: { name?: string; fullyQualifiedName?: string }
        }>
      }>('/databases?limit=200'),
      this.requestJson<{
        data?: Array<{
          id: string
          name: string
          fullyQualifiedName?: string
          service?: { name?: string }
          database?: { name?: string; fullyQualifiedName?: string }
        }>
      }>('/databaseSchemas?limit=500'),
    ])

    const serviceMap = new Map<string, CatalogServiceNode>()
    for (const svc of servicesRes.data ?? []) {
      serviceMap.set(svc.name, {
        id: svc.id,
        name: svc.name,
        fullyQualifiedName: svc.fullyQualifiedName ?? svc.name,
        serviceType: svc.serviceType ?? 'Database',
        databases: [],
      })
    }

    const dbMap = new Map<string, CatalogServiceNode['databases'][number]>()
    for (const db of databasesRes.data ?? []) {
      const svcName = db.service?.name ?? (db.fullyQualifiedName ?? '').split('.')[0] ?? 'default'
      if (!serviceMap.has(svcName)) {
        serviceMap.set(svcName, {
          id: `svc-${svcName}`,
          name: svcName,
          fullyQualifiedName: svcName,
          serviceType: 'Database',
          databases: [],
        })
      }
      const fqn = db.fullyQualifiedName ?? `${svcName}.${db.name}`
      const node = {
        id: db.id,
        name: db.name,
        fullyQualifiedName: fqn,
        serviceName: svcName,
        schemas: [],
      }
      dbMap.set(fqn, node)
      serviceMap.get(svcName)!.databases.push(node)
    }

    for (const sch of schemasRes.data ?? []) {
      const fqn = sch.fullyQualifiedName ?? sch.name
      const parts = fqn.split('.')
      const svcName = sch.service?.name ?? parts[0] ?? 'default'
      const dbFqn = sch.database?.fullyQualifiedName ?? parts.slice(0, 2).join('.')
      const dbNode = dbMap.get(dbFqn)
      if (dbNode) {
        dbNode.schemas.push({
          id: sch.id,
          name: sch.name,
          fullyQualifiedName: fqn,
          databaseFqn: dbFqn,
          serviceName: svcName,
        })
      }
    }

    return Array.from(serviceMap.values())
  }

  private async requestWithDomainFieldFallback<T>(
    buildPath: (domainField: 'domains' | 'domain') => string,
  ): Promise<T> {
    try {
      return await this.requestJson<T>(buildPath('domains'))
    } catch (error) {
      if (
        error instanceof OpenMetadataHttpError &&
        error.status === 400 &&
        /invalid field name\s+domains\b/i.test(error.message)
      ) {
        return await this.requestJson<T>(buildPath('domain'))
      }
      throw error
    }
  }

  async listTables(options: TableQueryOptions = {}): Promise<CatalogTablesResponse> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
    const buildPath = (domainField: 'domains' | 'domain') => {
      const params = new URLSearchParams()
      params.set('limit', String(limit))
      params.set('fields', `tags,${domainField},columns`)

      if (options.schema) {
        params.set('databaseSchema', options.schema)
      } else if (options.database) {
        params.set('database', options.database)
      }
      if (options.domain) {
        params.set('domain', options.domain)
      }
      if (options.after) {
        params.set('after', options.after)
      }
      return `/tables?${params.toString()}`
    }

    const res = await this.requestWithDomainFieldFallback<{
      data?: RawOmTable[]
      paging?: { after?: string; before?: string; total?: number }
    }>(buildPath)

    let rawTables = res.data ?? []
    if (options.domain) {
      rawTables = rawTables.filter((t) => tableMatchesDomain(t, options.domain!))
    }

    let tables = rawTables.map((t) => this.mapTableSummary(t))

    if (options.service) {
      const target = options.service.toLowerCase()
      tables = tables.filter((t) => t.serviceName.toLowerCase() === target)
    }
    if (options.q?.trim()) {
      const q = options.q.trim().toLowerCase()
      tables = tables.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.fullyQualifiedName.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.tagFQN.toLowerCase().includes(q)),
      )
    }

    const hasLocalFilter = Boolean(options.q?.trim() || options.service || options.domain)
    return {
      items: tables,
      total: hasLocalFilter ? tables.length : (res.paging?.total ?? tables.length),
      paging: {
        after: res.paging?.after ?? null,
        before: res.paging?.before ?? null,
        limit,
      },
    }
  }

  async getTableDetail(fqn: string): Promise<CatalogTableDetail> {
    const encodedFqn = encodeURIComponent(fqn)
    const table = await this.requestWithDomainFieldFallback<RawOmTable>(
      (domainField) =>
        `/tables/name/${encodedFqn}?fields=columns,tableConstraints,tags,${domainField},sampleData,profile`,
    )

    let upstreamLineage: CatalogLineageEdge[] = []
    let downstreamLineage: CatalogLineageEdge[] = []
    try {
      const lineage = await this.requestJson<{
        nodes?: Array<{ id: string; fullyQualifiedName?: string; name?: string }>
        upstreamEdges?: Array<{
          fromEntity: string
          toEntity: string
          lineageDetails?: {
            sqlQuery?: string
            columnsLineage?: Array<{ fromColumns?: string[]; toColumn?: string }>
          }
        }>
        downstreamEdges?: Array<{
          fromEntity: string
          toEntity: string
          lineageDetails?: {
            sqlQuery?: string
            columnsLineage?: Array<{ fromColumns?: string[]; toColumn?: string }>
          }
        }>
      }>(`/lineage/table/name/${encodeURIComponent(fqn)}?upstreamDepth=1&downstreamDepth=1`)

      const nodeById = new Map<string, { fqn: string; name: string }>()
      nodeById.set(table.id, { fqn: table.fullyQualifiedName, name: table.name })
      for (const n of lineage.nodes ?? []) {
        nodeById.set(n.id, {
          fqn: n.fullyQualifiedName ?? n.name ?? n.id,
          name: n.name ?? n.fullyQualifiedName ?? n.id,
        })
      }

      const mapEdge = (edge: {
        fromEntity: string
        toEntity: string
        lineageDetails?: {
          sqlQuery?: string
          columnsLineage?: Array<{ fromColumns?: string[]; toColumn?: string }>
        }
      }): CatalogLineageEdge => {
        const from = nodeById.get(edge.fromEntity) ?? { fqn: edge.fromEntity, name: edge.fromEntity }
        const to = nodeById.get(edge.toEntity) ?? { fqn: edge.toEntity, name: edge.toEntity }
        return {
          fromEntityFqn: from.fqn,
          fromEntityName: from.name,
          toEntityFqn: to.fqn,
          toEntityName: to.name,
          sqlQuery: edge.lineageDetails?.sqlQuery ?? null,
          columnMappings: (edge.lineageDetails?.columnsLineage ?? [])
            .filter((m) => Boolean(m.toColumn))
            .map((m) => ({
              fromColumns: m.fromColumns ?? [],
              toColumn: m.toColumn!,
            })),
        }
      }

      upstreamLineage = (lineage.upstreamEdges ?? []).map(mapEdge)
      downstreamLineage = (lineage.downstreamEdges ?? []).map(mapEdge)
    } catch {
      // Lineage endpoint is optional on some OpenMetadata deployments; degrade gracefully.
    }

    const summary = this.mapTableSummary(table)
    const tableSensitiveTag = findSensitiveTag(summary.tags)

    const pkColumns = new Set<string>()
    const fkTargets = new Map<string, string>()

    for (const constraint of table.tableConstraints ?? []) {
      const cType = (constraint.constraintType ?? '').toUpperCase()
      if (cType === 'PRIMARY_KEY') {
        for (const col of constraint.columns ?? []) {
          pkColumns.add(col.toLowerCase())
        }
      } else if (cType === 'FOREIGN_KEY') {
        const cols = constraint.columns ?? []
        const refs = constraint.referredColumns ?? []
        cols.forEach((col, i) => {
          fkTargets.set(col.toLowerCase(), refs[i] ?? refs[0] ?? 'referenced_table')
        })
      }
    }

    let piiMaskedColumnCount = 0
    const columns: CatalogColumnDetail[] = (table.columns ?? []).map((col) => {
      const colTags = normalizeTags(col.tags)
      const colSensitiveTag = findSensitiveTag(colTags) ?? tableSensitiveTag
      const isPiiSensitive = colSensitiveTag !== null

      const isPrimaryKey =
        pkColumns.has(col.name.toLowerCase()) ||
        (col.constraint ?? '').toUpperCase() === 'PRIMARY_KEY'
      const foreignKeyTarget = fkTargets.get(col.name.toLowerCase()) ?? null
      const isForeignKey =
        foreignKeyTarget !== null || (col.constraint ?? '').toUpperCase() === 'FOREIGN_KEY'

      let sampleValues: string[] = []
      let distinctCount: number | null =
        typeof col.profile?.distinctCount === 'number' ? col.profile.distinctCount : null

      if (isPiiSensitive) {
        piiMaskedColumnCount += 1
        sampleValues = []
      } else {
        const extracted = extractLowCardinalitySamples(col.name, table.sampleData)
        sampleValues = extracted.values
        if (distinctCount === null) {
          distinctCount = extracted.distinctCount
        }
      }

      return {
        name: col.name,
        fullyQualifiedName: col.fullyQualifiedName ?? `${table.fullyQualifiedName}.${col.name}`,
        dataType: col.dataType ?? 'STRING',
        dataTypeDisplay: col.dataTypeDisplay ?? col.dataType ?? 'STRING',
        description: col.description ?? '',
        isPrimaryKey,
        isForeignKey,
        foreignKeyTarget,
        tags: colTags,
        isPiiSensitive,
        piiRedactedReason: isPiiSensitive
          ? `Sample values excluded due to sensitive classification (${colSensitiveTag})`
          : null,
        sampleValues,
        distinctCount,
      }
    })

    return {
      ...summary,
      columns,
      upstreamLineage,
      downstreamLineage,
      sampleRowCount: table.sampleData?.rows?.length ?? 0,
      piiMaskedColumnCount,
    }
  }

  private mapTableSummary(table: RawOmTable): CatalogTableSummary {
    const parts = parseTableFqnParts(table)
    const domain = extractDomainRef(table)
    const isView = (table.tableType ?? '').toUpperCase().includes('VIEW')
    return {
      id: table.id,
      name: table.name,
      fullyQualifiedName: table.fullyQualifiedName,
      tableType: isView ? 'View' : 'Table',
      domainFqn: domain.fqn,
      domainName: domain.name,
      serviceName: parts.serviceName,
      databaseName: parts.databaseName,
      schemaName: parts.schemaName,
      description: table.description ?? '',
      columnCount: table.columns?.length ?? 0,
      tags: normalizeTags(table.tags),
      updatedAt:
        typeof table.updatedAt === 'number'
          ? new Date(table.updatedAt).toISOString()
          : table.updatedAt,
    }
  }
}
