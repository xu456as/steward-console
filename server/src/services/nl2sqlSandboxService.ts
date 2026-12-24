import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import type { Parser as SqlParser } from 'node-sql-parser'
import {
  sandboxTraceSchema,
  type CatalogTableDetail,
  type LinkTypeSpec,
  type MetricSpec,
  type ObjectTypeSpec,
  type OntologyDraft,
  type RecalledElement,
  type ResolvedBindingSummary,
  type SandboxAgentTrace,
  type SandboxQueryInput,
  type SandboxTrace,
  type SqlValidationDiagnostic,
  type SqlValidationResult,
  type BusinessFilterSpec,
} from '@shared'
import type { DatabaseAdapter } from '../db/adapter.js'
import type { DataAgentService } from './dataAgentService.js'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import { managedGlossaryNameForWorkspace } from './openmetadataPublisher.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'
import type { ValidationAndVersionService } from './validationAndVersionService.js'

const require = createRequire(import.meta.url)
const { Parser } = require('node-sql-parser') as { Parser: typeof SqlParser }
const sqlParser = new Parser()

/**
 * Clean extension seam for optional read-only test database execution.
 */
export interface ReadOnlySqlExecutor {
  executeReadOnly(sql: string): Promise<{
    rowCount: number
    previewRows: Array<Record<string, unknown>>
  }>
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fa5_]+/)
    .filter((t) => t.length >= 2)
}

function keywordScore(queryTokens: string[], haystack: string): number {
  if (queryTokens.length === 0) return 0.2
  const lower = haystack.toLowerCase()
  let hits = 0
  for (const tok of queryTokens) {
    if (lower.includes(tok)) hits += 1
  }
  return Math.round((hits / queryTokens.length) * 100) / 100
}

function extractColName(field: unknown): string | null {
  if (typeof field === 'string') return field
  if (field && typeof field === 'object') {
    const rec = field as { expr?: { value?: unknown }; value?: unknown }
    if (typeof rec.expr?.value === 'string') return rec.expr.value
    if (typeof rec.value === 'string') return rec.value
  }
  return null
}

function walkAstForRefs(
  node: unknown,
  tables: Array<{ db?: string | null; table: string; as?: string | null; hasJoin: boolean; hasOn: boolean }>,
  columns: Array<{ table: string | null; column: string }>,
  literalComparisons: Array<{ column: string; literal: string; literalType: 'string' | 'number' }>,
): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) walkAstForRefs(item, tables, columns, literalComparisons)
    return
  }
  const rec = node as Record<string, unknown>

  if (Array.isArray(rec.from)) {
    for (const item of rec.from) {
      if (item && typeof item === 'object') {
        const f = item as Record<string, unknown>
        if (typeof f.table === 'string' && f.table) {
          tables.push({
            db: typeof f.db === 'string' ? f.db : null,
            table: f.table,
            as: typeof f.as === 'string' ? f.as : null,
            hasJoin: Boolean(f.join),
            hasOn: Boolean(f.on || f.using),
          })
        }
      }
    }
  }

  if (rec.type === 'column_ref') {
    const col = extractColName(rec.column)
    if (col && col !== '*') {
      columns.push({
        table: typeof rec.table === 'string' ? rec.table : null,
        column: col,
      })
    }
  }

  if (rec.type === 'binary_expr' && rec.left && rec.right) {
    const left = rec.left as Record<string, unknown>
    const right = rec.right as Record<string, unknown>
    if (left.type === 'column_ref') {
      const col = extractColName(left.column)
      if (col) {
        if (right.type === 'single_quote_string' && typeof right.value === 'string') {
          literalComparisons.push({ column: col, literal: right.value, literalType: 'string' })
        } else if (right.type === 'number' && right.value !== undefined) {
          literalComparisons.push({ column: col, literal: String(right.value), literalType: 'number' })
        }
      }
    }
  }

  for (const [key, val] of Object.entries(rec)) {
    if (key === 'from') continue
    walkAstForRefs(val, tables, columns, literalComparisons)
  }
}

export function validateSqlAgainstSchemas(
  sql: string,
  tableSchemas: Record<string, CatalogTableDetail>,
): SqlValidationResult {
  const diagnostics: SqlValidationDiagnostic[] = []
  const referencedTables: string[] = []
  const referencedColumns: string[] = []
  const piiSafeSamplesChecked: SqlValidationResult['piiSafeSamplesChecked'] = []

  const trimmed = sql.trim().replace(/;+$/, '')
  if (!trimmed) {
    return {
      valid: false,
      astParsed: false,
      referencedTables: [],
      referencedColumns: [],
      piiSafeSamplesChecked: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: 'Generated SQL statement is empty.',
        },
      ],
    }
  }

  let ast: unknown
  try {
    ast = sqlParser.astify(trimmed, { database: 'PostgresQL' })
  } catch (error) {
    return {
      valid: false,
      astParsed: false,
      referencedTables: [],
      referencedColumns: [],
      piiSafeSamplesChecked: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: `SQL AST parse error: ${error instanceof Error ? error.message : String(error)}`,
          suggestion: 'Inspect Metric or Business Filter SQL expressions for syntax issues.',
        },
      ],
    }
  }

  const parsedTables: Array<{
    db?: string | null
    table: string
    as?: string | null
    hasJoin: boolean
    hasOn: boolean
  }> = []
  const parsedCols: Array<{ table: string | null; column: string }> = []
  const literalComparisons: Array<{ column: string; literal: string; literalType: 'string' | 'number' }> = []
  walkAstForRefs(ast, parsedTables, parsedCols, literalComparisons)

  // Map SQL table names / aliases to CatalogTableDetail
  const schemaList = Object.values(tableSchemas)
  const resolvedTableByAlias = new Map<string, CatalogTableDetail>()

  const findSchemaByTableRef = (dbName: string | null | undefined, tblName: string): CatalogTableDetail | null => {
    const targetName = tblName.toLowerCase()
    const qualified = dbName ? `${dbName}.${tblName}`.toLowerCase() : null
    for (const s of schemaList) {
      const fqnLower = s.fullyQualifiedName.toLowerCase()
      if (qualified && fqnLower.endsWith(`.${qualified}`)) return s
      if (s.name.toLowerCase() === targetName || fqnLower === targetName) return s
    }
    return null
  }

  for (const ref of parsedTables) {
    const label = ref.db ? `${ref.db}.${ref.table}` : ref.table
    referencedTables.push(label)

    if (ref.hasJoin && !ref.hasOn) {
      diagnostics.push({
        severity: 'error',
        code: 'MISSING_JOIN_CONDITION',
        message: `Joined table "${label}" is missing an ON/USING join predicate.`,
        suggestion: 'Bind FK or bridge-table join keys on the Link Type connecting these Objects.',
      })
    }

    const matchedSchema = findSchemaByTableRef(ref.db, ref.table)
    if (!matchedSchema) {
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_TABLE',
        message: `Table "${label}" does not match any bound OpenMetadata table in this Ontology.`,
        suggestion: 'Bind the referenced Object Type to a valid OpenMetadata Table/View.',
      })
    } else {
      resolvedTableByAlias.set(ref.table.toLowerCase(), matchedSchema)
      if (ref.as) resolvedTableByAlias.set(ref.as.toLowerCase(), matchedSchema)
    }
  }

  const allResolvedSchemas = Array.from(new Set(resolvedTableByAlias.values()))

  // Verify every referenced column exists and check PII/sample metadata
  const checkedSampleKeys = new Set<string>()
  for (const colRef of parsedCols) {
    const colLabel = colRef.table ? `${colRef.table}.${colRef.column}` : colRef.column
    referencedColumns.push(colLabel)

    const candidateSchemas = colRef.table
      ? resolvedTableByAlias.has(colRef.table.toLowerCase())
        ? [resolvedTableByAlias.get(colRef.table.toLowerCase())!]
        : []
      : allResolvedSchemas

    if (candidateSchemas.length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_COLUMN',
        message: `Column "${colLabel}" references unknown table alias "${colRef.table}".`,
        suggestion: 'Check table aliases and Link join definitions.',
      })
      continue
    }

    let matchedCol = null as CatalogTableDetail['columns'][number] | null
    let matchedTable = null as CatalogTableDetail | null
    for (const s of candidateSchemas) {
      const found = s.columns.find((c) => c.name.toLowerCase() === colRef.column.toLowerCase())
      if (found) {
        matchedCol = found
        matchedTable = s
        break
      }
    }

    if (!matchedCol || !matchedTable) {
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_COLUMN',
        message: `Hallucinated or unmapped column "${colLabel}" was not found in bound OpenMetadata table schema(s).`,
        suggestion: 'Verify Property physical column bindings or run Schema Drift check.',
      })
      continue
    }

    if (matchedCol.isPiiSensitive) {
      diagnostics.push({
        severity: 'warning',
        code: 'PII_COLUMN_REFERENCED',
        message: `Column "${matchedTable.name}.${matchedCol.name}" is tagged PII-sensitive; sample values remain masked.`,
      })
    }

    const sKey = `${matchedTable.fullyQualifiedName}.${matchedCol.name}`
    if (!checkedSampleKeys.has(sKey) && (matchedCol.sampleValues.length > 0 || matchedCol.isPiiSensitive)) {
      checkedSampleKeys.add(sKey)
      piiSafeSamplesChecked.push({
        tableFqn: matchedTable.fullyQualifiedName,
        column: matchedCol.name,
        sampleValues: matchedCol.isPiiSensitive ? [] : matchedCol.sampleValues,
        piiMasked: matchedCol.isPiiSensitive,
      })
    }
  }

  // Verify literal type & low-cardinality enum values in WHERE comparisons
  for (const cmp of literalComparisons) {
    for (const s of allResolvedSchemas) {
      const col = s.columns.find((c) => c.name.toLowerCase() === cmp.column.toLowerCase())
      if (!col) continue
      const dt = col.dataType.toUpperCase()
      const isNumericCol = ['INT', 'INTEGER', 'BIGINT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE'].some((t) =>
        dt.includes(t),
      )
      if (isNumericCol && cmp.literalType === 'string' && Number.isNaN(Number(cmp.literal))) {
        diagnostics.push({
          severity: 'error',
          code: 'TYPE_MISMATCH',
          message: `Column "${s.name}.${col.name}" has type ${col.dataType} but is compared against non-numeric string '${cmp.literal}'.`,
        })
      }
      if (
        !col.isPiiSensitive &&
        col.sampleValues.length > 0 &&
        cmp.literalType === 'string' &&
        !col.sampleValues.some((v) => v.toLowerCase() === cmp.literal.toLowerCase())
      ) {
        diagnostics.push({
          severity: 'warning',
          code: 'ENUM_VALUE_WARNING',
          message: `Filter value '${cmp.literal}' on "${s.name}.${col.name}" was not observed in PII-safe low-cardinality enum samples [${col.sampleValues.join(', ')}].`,
        })
      }
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error')
  return {
    valid: !hasErrors,
    astParsed: true,
    referencedTables: Array.from(new Set(referencedTables)),
    referencedColumns: Array.from(new Set(referencedColumns)),
    piiSafeSamplesChecked,
    diagnostics,
  }
}

function sqlTableNameFromFqn(fqn: string): string {
  const parts = fqn.split('.')
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`
  }
  return fqn
}

function buildDeterministicSql(
  objects: ObjectTypeSpec[],
  links: LinkTypeSpec[],
  metrics: MetricSpec[],
  filters: BusinessFilterSpec[],
): { sql: string; bindings: ResolvedBindingSummary } {
  const boundObjects = objects.filter((o) => Boolean(o.binding?.primaryTableFqn))
  const aliasByObjId = new Map<string, string>()
  const tables: ResolvedBindingSummary['tables'] = []
  const joinPaths: ResolvedBindingSummary['joinPaths'] = []
  const wherePredicates: string[] = []
  const metricExpressions: ResolvedBindingSummary['metricExpressions'] = []

  boundObjects.forEach((obj, idx) => {
    const alias = `t${idx + 1}`
    aliasByObjId.set(obj.id, alias)
    const primaryFqn = obj.binding!.primaryTableFqn
    const cols = obj.properties
      .filter((p) => p.binding?.mode === 'column' && p.binding.columnName)
      .map((p) => p.binding!.columnName)
    tables.push({
      objectName: obj.displayName,
      tableFqn: primaryFqn,
      alias,
      rowFilterSql: obj.binding!.rowFilterSql || undefined,
      columns: cols,
    })
    if (obj.binding!.rowFilterSql?.trim()) {
      wherePredicates.push(`(${obj.binding!.rowFilterSql.trim()})`)
    }
  })

  if (boundObjects.length === 0) {
    return {
      sql: '-- No physically bound Object Types matched this question.',
      bindings: { tables, joinPaths, wherePredicates, metricExpressions },
    }
  }

  const rootObj = boundObjects[0]
  const rootAlias = aliasByObjId.get(rootObj.id)!
  const joinedObjIds = new Set<string>([rootObj.id])
  const joinClauses: string[] = []

  // Attach 1:1 extension tables on root object
  for (const ext of rootObj.binding?.extensionTables ?? []) {
    const extAlias = ext.alias || 'ext1'
    const joinClause = `${ext.joinType} JOIN ${sqlTableNameFromFqn(ext.tableFqn)} AS ${extAlias} ON ${rootAlias}.${ext.primaryColumn} = ${extAlias}.${ext.extensionColumn}`
    joinClauses.push(joinClause)
  }

  // Resolve links connecting recalled objects (FK or M:N bridge table!)
  for (const link of links) {
    if (!link.binding) continue
    const srcIn = joinedObjIds.has(link.sourceObjectId)
    const dstIn = joinedObjIds.has(link.targetObjectId)
    if (srcIn && dstIn) continue
    if (!srcIn && !dstIn) continue

    const targetId = srcIn ? link.targetObjectId : link.sourceObjectId
    const targetObj = boundObjects.find((o) => o.id === targetId)
    const srcAlias = aliasByObjId.get(link.sourceObjectId)
    const dstAlias = aliasByObjId.get(link.targetObjectId)
    if (!targetObj || !srcAlias || !dstAlias) continue

    if (link.binding.mode === 'foreign_key' && link.binding.joinColumns.length > 0) {
      const onClause = link.binding.joinColumns
        .map((pair) => `${srcAlias}.${pair.sourceColumn} = ${dstAlias}.${pair.targetColumn}`)
        .join(' AND ')
      const targetSqlTable = sqlTableNameFromFqn(targetObj.binding!.primaryTableFqn)
      const targetAlias = aliasByObjId.get(targetId)!
      const joinSql = `LEFT JOIN ${targetSqlTable} AS ${targetAlias} ON ${onClause}`
      joinClauses.push(joinSql)
      joinPaths.push({
        linkName: link.displayName,
        cardinality: link.cardinality,
        mode: 'foreign_key',
        joinSql,
      })
      joinedObjIds.add(targetId)
    } else if (link.binding.mode === 'bridge_table' && link.binding.bridgeTableFqn) {
      const bridgeAlias = `br_${link.apiName.slice(0, 8)}`
      const bridgeTable = sqlTableNameFromFqn(link.binding.bridgeTableFqn)
      const targetSqlTable = sqlTableNameFromFqn(targetObj.binding!.primaryTableFqn)
      const targetAlias = aliasByObjId.get(targetId)!
      const j1 = `LEFT JOIN ${bridgeTable} AS ${bridgeAlias} ON ${srcAlias}.${link.binding.sourceKeyColumn} = ${bridgeAlias}.${link.binding.bridgeSourceColumn}`
      const j2 = `LEFT JOIN ${targetSqlTable} AS ${targetAlias} ON ${bridgeAlias}.${link.binding.bridgeTargetColumn} = ${targetAlias}.${link.binding.targetKeyColumn}`
      joinClauses.push(j1, j2)
      joinPaths.push({
        linkName: link.displayName,
        cardinality: link.cardinality,
        mode: 'bridge_table',
        joinSql: `${j1} ${j2}`,
      })
      joinedObjIds.add(targetId)
    }
  }

  for (const flt of filters) {
    if (flt.whereSql.trim()) {
      wherePredicates.push(`(${flt.whereSql.trim()})`)
    }
  }

  const selectCols: string[] = []
  const groupByCols: string[] = []

  // Pick a display/group column from non-root joined objects (or root PK/title)
  if (metrics.length > 0) {
    const dimObj = boundObjects.length > 1 ? boundObjects[1] : rootObj
    const dimAlias = aliasByObjId.get(dimObj.id)!
    const dimProp =
      dimObj.properties.find((p) => p.binding?.mode === 'column' && (p.isTitle || p.isPrimaryKey)) ??
      dimObj.properties.find((p) => p.binding?.mode === 'column')
    if (dimProp?.binding?.columnName) {
      const dimExpr = `${dimAlias}.${dimProp.binding.columnName}`
      selectCols.push(dimExpr)
      groupByCols.push(dimExpr)
    }
    for (const m of metrics) {
      if (m.sqlExpression.trim()) {
        selectCols.push(`${m.sqlExpression.trim()} AS ${m.apiName}`)
        metricExpressions.push({ name: m.displayName, sql: m.sqlExpression, unit: m.unit })
      }
    }
  } else {
    for (const obj of boundObjects) {
      if (!joinedObjIds.has(obj.id)) continue
      const alias = aliasByObjId.get(obj.id)!
      for (const prop of obj.properties.slice(0, 4)) {
        if (prop.binding?.mode === 'column' && prop.binding.columnName) {
          selectCols.push(`${alias}.${prop.binding.columnName}`)
        }
      }
    }
  }

  if (selectCols.length === 0) {
    selectCols.push(`${rootAlias}.*`)
  }

  const sqlParts = [
    `SELECT ${selectCols.join(', ')}`,
    `FROM ${sqlTableNameFromFqn(rootObj.binding!.primaryTableFqn)} AS ${rootAlias}`,
    ...joinClauses,
  ]
  if (wherePredicates.length > 0) {
    sqlParts.push(`WHERE ${wherePredicates.join(' AND ')}`)
  }
  if (groupByCols.length > 0 && metrics.length > 0) {
    sqlParts.push(`GROUP BY ${groupByCols.join(', ')}`)
  }

  return {
    sql: sqlParts.join('\n'),
    bindings: { tables, joinPaths, wherePredicates, metricExpressions },
  }
}

function extractSqlFromAgentText(rawText: string): string | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  const sqlFence = trimmed.match(/```sql\s*([\s\S]*?)```/i)
  if (sqlFence?.[1]?.trim()) return sqlFence[1].trim()
  const jsonFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = jsonFence ? jsonFence[1].trim() : trimmed
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(candidate.slice(first, last + 1)) as { sql?: unknown }
      if (typeof parsed.sql === 'string' && parsed.sql.trim()) {
        return parsed.sql.trim()
      }
    } catch {
      // ignore
    }
  }
  const selectMatch = trimmed.match(/\b(SELECT\s+[\s\S]+?)(?:;|\n\n|$)/i)
  return selectMatch?.[1]?.trim() ?? null
}

export class Nl2SqlSandboxService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly workspaces: OntologyWorkspaceService,
    private readonly versions: ValidationAndVersionService,
    private readonly omSettings: OpenMetadataSettingsService,
    private readonly dataAgent: DataAgentService,
    private readonly readOnlyExecutor?: ReadOnlySqlExecutor,
  ) {}

  /**
   * Reconstructs an OntologyDraft purely from live OpenMetadata APIs (glossaryTerms + metrics)
   * without relying on OpenMetadata vector semantic search!
   */
  async retrievePublishedModelFromOpenMetadata(
    workspaceId: string,
  ): Promise<{ draft: OntologyDraft; glossaryFqn: string }> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const activeVer = workspace.activeVersionId
      ? await this.versions.getVersionById(workspaceId, workspace.activeVersionId)
      : null
    const glossaryFqn =
      activeVer?.syncDetails?.glossaryFqn ??
      managedGlossaryNameForWorkspace(workspace.id, workspace.name)

    const client = await this.omSettings.getClient()
    const glossary = await client.requestJson<{ id: string; fullyQualifiedName?: string }>(
      `/glossaries/name/${encodeURIComponent(glossaryFqn)}?fields=extension`,
    )

    const termsRes = await client.requestJson<{
      data?: Array<{
        id: string
        name: string
        fullyQualifiedName: string
        displayName?: string
        description?: string
        synonyms?: string[]
        tags?: Array<{ tagFQN: string }>
        extension?: { bindingSpecJson?: string; joinSpecJson?: string }
      }>
    }>(`/glossaryTerms?glossary=${encodeURIComponent(glossary.id)}&limit=500`)

    const objects: ObjectTypeSpec[] = []
    const links: LinkTypeSpec[] = []
    const businessFilters: BusinessFilterSpec[] = []

    const objIdByApi = new Map<string, string>()

    for (const term of termsRes.data ?? []) {
      const tagFqns = (term.tags ?? []).map((t) => t.tagFQN)
      if (tagFqns.includes('OntologyRole.ObjectType') && term.extension?.bindingSpecJson) {
        const spec = JSON.parse(term.extension.bindingSpecJson) as {
          objectId?: string
          apiName: string
          displayName: string
          primaryTableFqn: string
          rowFilterSql?: string
          extensionTables?: ObjectTypeSpec['binding'] extends infer B
            ? B extends { extensionTables: infer E }
              ? E
              : never
            : never
          properties?: Array<{
            apiName: string
            displayName: string
            dataType: string
            isPrimaryKey?: boolean
            isTitle?: boolean
            synonyms?: string[]
            enumDescriptions?: Array<{ value: string; description: string }>
            binding?: ObjectTypeSpec['properties'][number]['binding']
          }>
        }
        const objId = spec.objectId ?? term.id
        objIdByApi.set(spec.apiName, objId)
        objects.push({
          id: objId,
          apiName: spec.apiName,
          displayName: spec.displayName || term.displayName || term.name,
          description: term.description ?? '',
          synonyms: term.synonyms ?? [],
          binding: spec.primaryTableFqn
            ? {
                primaryTableFqn: spec.primaryTableFqn,
                rowFilterSql: spec.rowFilterSql ?? '',
                extensionTables: spec.extensionTables ?? [],
              }
            : null,
          properties: (spec.properties ?? []).map((p, idx) => ({
            id: `${objId}_p${idx}`,
            apiName: p.apiName,
            displayName: p.displayName,
            dataType: p.dataType || 'STRING',
            description: '',
            isPrimaryKey: Boolean(p.isPrimaryKey),
            isTitle: Boolean(p.isTitle),
            synonyms: p.synonyms ?? [],
            enumDescriptions: p.enumDescriptions ?? [],
            binding: p.binding ?? null,
          })),
        })
      }
    }

    for (const term of termsRes.data ?? []) {
      const tagFqns = (term.tags ?? []).map((t) => t.tagFQN)
      if (tagFqns.includes('OntologyRole.LinkType') && term.extension?.joinSpecJson) {
        const spec = JSON.parse(term.extension.joinSpecJson) as {
          linkId?: string
          apiName: string
          displayName: string
          sourceObject: string
          targetObject: string
          direction?: 'directed' | 'bidirectional'
          cardinality?: '1:1' | '1:N' | 'M:N'
          binding?: LinkTypeSpec['binding']
        }
        links.push({
          id: spec.linkId ?? term.id,
          apiName: spec.apiName,
          displayName: spec.displayName || term.displayName || term.name,
          sourceObjectId: objIdByApi.get(spec.sourceObject) ?? spec.sourceObject,
          targetObjectId: objIdByApi.get(spec.targetObject) ?? spec.targetObject,
          direction: spec.direction ?? 'directed',
          cardinality: spec.cardinality ?? '1:N',
          description: term.description ?? '',
          binding: spec.binding ?? null,
        })
      } else if (tagFqns.includes('OntologyRole.RuleOrLogic') && term.extension?.bindingSpecJson) {
        const spec = JSON.parse(term.extension.bindingSpecJson) as {
          filterId?: string
          apiName: string
          displayName: string
          objectTypeApiName: string
          whereSql: string
          sourceTableFqns?: string[]
          sourceColumnFqns?: string[]
        }
        businessFilters.push({
          id: spec.filterId ?? term.id,
          apiName: spec.apiName,
          displayName: spec.displayName || term.displayName || term.name,
          objectTypeId: objIdByApi.get(spec.objectTypeApiName) ?? spec.objectTypeApiName,
          description: term.description ?? '',
          whereSql: spec.whereSql,
          sourceTableFqns: spec.sourceTableFqns ?? [],
          sourceColumnFqns: spec.sourceColumnFqns ?? [],
        })
      }
    }

    // Retrieve native OpenMetadata Metric entities belonging to this workspace
    const metricsRes = await client.requestJson<{
      data?: Array<{
        id: string
        name: string
        displayName?: string
        description?: string
        metricExpression?: { code?: string }
        unitOfMeasurement?: string
        granularity?: string
        extension?: { bindingSpecJson?: string }
      }>
    }>('/metrics?limit=500')

    const metrics: MetricSpec[] = []
    const prefix = `${workspace.id}__`
    for (const m of metricsRes.data ?? []) {
      if (!m.name.startsWith(prefix)) continue
      const parsedSpec = m.extension?.bindingSpecJson
        ? (JSON.parse(m.extension.bindingSpecJson) as {
            apiName?: string
            unit?: string
            granularity?: string
            sqlExpression?: string
            sourceTableFqns?: string[]
            sourceColumnFqns?: string[]
          })
        : {}
      metrics.push({
        id: m.id,
        apiName: parsedSpec.apiName ?? m.name.slice(prefix.length),
        displayName: m.displayName ?? m.name,
        description: m.description ?? '',
        unit: parsedSpec.unit ?? m.unitOfMeasurement ?? '',
        granularity: parsedSpec.granularity ?? m.granularity ?? '',
        sqlExpression: parsedSpec.sqlExpression ?? m.metricExpression?.code ?? '',
        objectTypeId: null,
        sourceTableFqns: parsedSpec.sourceTableFqns ?? [],
        sourceColumnFqns: parsedSpec.sourceColumnFqns ?? [],
      })
    }

    return {
      draft: { objects, links, metrics, businessFilters },
      glossaryFqn: glossary.fullyQualifiedName ?? glossaryFqn,
    }
  }

  async runVerification(input: SandboxQueryInput): Promise<SandboxTrace> {
    const workspace = await this.workspaces.getWorkspace(input.workspaceId)
    let activeModel: OntologyDraft
    let retrievalSource: string
    const sourceTag: 'studio_draft' | 'openmetadata_api' =
      input.mode === 'published' ? 'openmetadata_api' : 'studio_draft'

    if (input.mode === 'published') {
      const retrieved = await this.retrievePublishedModelFromOpenMetadata(input.workspaceId)
      activeModel = retrieved.draft
      retrievalSource = `OpenMetadata Published Glossary (${retrieved.glossaryFqn})`
    } else {
      activeModel = workspace.draft
      retrievalSource = `Studio Draft (${workspace.name})`
    }

    // Stage 1: Recall relevant Objects, Links, Metrics, Business Filters via keyword/synonym matching
    const qTokens = tokenize(input.question)
    const recalledElements: RecalledElement[] = []

    const scoredObjects = activeModel.objects
      .map((obj) => ({
        obj,
        score: keywordScore(
          qTokens,
          `${obj.displayName} ${obj.apiName} ${obj.description} ${obj.synonyms.join(' ')} ${obj.properties.map((p) => `${p.displayName} ${p.apiName}`).join(' ')}`,
        ),
      }))
      .sort((a, b) => b.score - a.score)

    const recalledObjects = scoredObjects.filter((s) => s.score > 0).map((s) => s.obj)
    const effectiveObjects =
      recalledObjects.length > 0 ? recalledObjects : activeModel.objects.slice(0, 3)

    for (const s of scoredObjects.filter((x) => effectiveObjects.includes(x.obj))) {
      recalledElements.push({
        kind: 'object',
        name: s.obj.displayName,
        apiName: s.obj.apiName,
        score: s.score || 0.25,
        source: sourceTag,
        summary: s.obj.binding?.primaryTableFqn || s.obj.description,
      })
    }

    const recalledObjIds = new Set(effectiveObjects.map((o) => o.id))

    const recalledLinks = activeModel.links.filter(
      (l) =>
        (recalledObjIds.has(l.sourceObjectId) && recalledObjIds.has(l.targetObjectId)) ||
        keywordScore(qTokens, `${l.displayName} ${l.apiName} ${l.description}`) > 0,
    )
    // Pull in endpoints of directly matched links so multi-table joins are complete
    for (const l of recalledLinks) {
      for (const id of [l.sourceObjectId, l.targetObjectId]) {
        if (!recalledObjIds.has(id)) {
          const extraObj = activeModel.objects.find((o) => o.id === id)
          if (extraObj) {
            effectiveObjects.push(extraObj)
            recalledObjIds.add(id)
          }
        }
      }
      recalledElements.push({
        kind: 'link',
        name: l.displayName,
        apiName: l.apiName,
        score: Math.max(0.5, keywordScore(qTokens, `${l.displayName} ${l.apiName}`)),
        source: sourceTag,
        summary: `${l.cardinality} (${l.binding?.mode ?? 'unbound'})`,
      })
    }

    const recalledMetrics = activeModel.metrics.filter(
      (m) => keywordScore(qTokens, `${m.displayName} ${m.apiName} ${m.description}`) > 0,
    )
    for (const m of recalledMetrics) {
      recalledElements.push({
        kind: 'metric',
        name: m.displayName,
        apiName: m.apiName,
        score: keywordScore(qTokens, `${m.displayName} ${m.apiName} ${m.description}`),
        source: sourceTag,
        summary: m.sqlExpression,
      })
    }

    const recalledFilters = activeModel.businessFilters.filter(
      (f) => keywordScore(qTokens, `${f.displayName} ${f.apiName} ${f.description}`) > 0,
    )
    for (const f of recalledFilters) {
      recalledElements.push({
        kind: 'businessFilter',
        name: f.displayName,
        apiName: f.apiName,
        score: keywordScore(qTokens, `${f.displayName} ${f.apiName} ${f.description}`),
        source: sourceTag,
        summary: f.whereSql,
      })
    }

    // Stage 2 & Stage 3: Build resolved physical bindings & generate SQL
    const { sql: deterministicSql, bindings } = buildDeterministicSql(
      effectiveObjects,
      recalledLinks,
      recalledMetrics,
      recalledFilters,
    )

    let generatedSql = deterministicSql
    let generatorKind: 'dataagent_nl2sql' | 'deterministic_semantic' = 'deterministic_semantic'
    let agentTrace: SandboxAgentTrace | null = null

    if (input.overrideSqlForValidation?.trim()) {
      generatedSql = input.overrideSqlForValidation.trim()
    } else {
      const daCfg = await this.dataAgent.resolveConfig()
      if (daCfg) {
        try {
          const sandboxPrompt = [
            '[MODE: NL2SQL_SANDBOX]',
            '1. Call `steward-console__save_sandbox_context` with the bound tables, join paths, metrics, filters, and baseline SQL below.',
            '2. Delegate SQL generation/validation/reflection to the `nl2sql` subagent.',
            '3. Call `steward-console__emit_sandbox_sql` with the final single executable PostgreSQL SELECT statement using ONLY the bound tables, columns, JOIN ON paths, metrics, and WHERE filters.',
            '',
            `Question: ${input.question}`,
            `Resolved Bindings JSON:\n${JSON.stringify(bindings)}`,
            `Baseline SQL:\n${deterministicSql}`,
          ].join('\n')

          const runResult = await this.dataAgent.runAgent({
            threadId: `steward-sandbox-${input.workspaceId}-${crypto.randomUUID().slice(0, 8)}`,
            message: sandboxPrompt,
          })

          const candidateSql =
            runResult.sandboxSqlPayload?.sql?.trim() ||
            extractSqlFromAgentText(runResult.finalText)
          if (candidateSql) {
            generatedSql = candidateSql
            generatorKind = 'dataagent_nl2sql'
          }
          agentTrace = {
            threadId: runResult.threadId,
            runId: runResult.runId,
            toolCalls: runResult.toolEvents,
            assistantSummary:
              runResult.sandboxSqlPayload?.rationale || runResult.finalText.slice(0, 500),
            durationMs: runResult.durationMs,
          }
        } catch {
          // Fall back gracefully to deterministic semantic SQL when DataAgent is unreachable
        }
      }
    }

    // Stage 4: Fetch live OpenMetadata table schemas for AST validation & PII-safe sample verification
    const tableSchemas: Record<string, CatalogTableDetail> = {}
    const fqnsToFetch = new Set<string>()
    for (const t of bindings.tables) fqnsToFetch.add(t.tableFqn)
    for (const obj of effectiveObjects) {
      for (const ext of obj.binding?.extensionTables ?? []) fqnsToFetch.add(ext.tableFqn)
    }
    for (const l of recalledLinks) {
      if (l.binding?.bridgeTableFqn) fqnsToFetch.add(l.binding.bridgeTableFqn)
    }
    for (const m of recalledMetrics) {
      for (const fqn of m.sourceTableFqns) fqnsToFetch.add(fqn)
    }

    try {
      const client = await this.omSettings.getClient()
      await Promise.all(
        Array.from(fqnsToFetch).map(async (fqn) => {
          try {
            tableSchemas[fqn] = await client.getTableDetail(fqn)
          } catch {
            // Table missing will be flagged cleanly by validator
          }
        }),
      )
    } catch {
      // OpenMetadata unavailable
    }

    const validation: SqlValidationResult = validateSqlAgainstSchemas(generatedSql, tableSchemas)

    if (validation.valid && this.readOnlyExecutor) {
      const execRes = await this.readOnlyExecutor.executeReadOnly(generatedSql)
      validation.readOnlyExecution = {
        executed: true,
        rowCount: execRes.rowCount,
        previewRows: execRes.previewRows,
        note: 'Executed against configured read-only sandbox database.',
      }
    } else {
      validation.readOnlyExecution = {
        executed: false,
        note: 'Static AST + OpenMetadata schema validation complete (read-only DB execution seam available).',
      }
    }

    const trace: SandboxTrace = sandboxTraceSchema.parse({
      id: `run_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: input.workspaceId,
      mode: input.mode,
      question: input.question,
      retrievalSource,
      stage1Recalled: recalledElements,
      stage2Bindings: bindings,
      stage3Sql: generatedSql,
      stage3Generator: generatorKind,
      stage4Validation: validation,
      agentTrace,
      createdAt: new Date().toISOString(),
    })

    await this.db.execute(
      'INSERT INTO sandbox_runs (id, workspace_id, mode, question, trace_json, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [trace.id, trace.workspaceId, trace.mode, trace.question, JSON.stringify(trace), trace.createdAt],
    )

    return trace
  }

  async listHistory(workspaceId: string): Promise<SandboxTrace[]> {
    await this.workspaces.getWorkspace(workspaceId)
    const rows = await this.db.query<{ trace_json: string }>(
      'SELECT trace_json FROM sandbox_runs WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 30',
      [workspaceId],
    )
    return rows.map((r) => sandboxTraceSchema.parse(JSON.parse(r.trace_json)))
  }
}
