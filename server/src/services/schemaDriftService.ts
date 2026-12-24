import type {
  CatalogColumnDetail,
  CatalogTableDetail,
  DriftIssue,
  ObjectTypeSpec,
  OntologyDraft,
  SchemaDriftReport,
} from '@shared'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'

const NUMERIC_TYPES = new Set([
  'INT',
  'INTEGER',
  'BIGINT',
  'SMALLINT',
  'TINYINT',
  'NUMBER',
  'NUMERIC',
  'DECIMAL',
  'FLOAT',
  'DOUBLE',
  'REAL',
])
const STRING_TYPES = new Set(['STRING', 'VARCHAR', 'CHAR', 'TEXT', 'ENUM', 'UUID', 'NVARCHAR'])
const DATE_TYPES = new Set(['DATE', 'DATETIME', 'TIMESTAMP', 'TIMESTAMPTZ', 'TIME'])
const BOOL_TYPES = new Set(['BOOLEAN', 'BOOL', 'BIT'])

export function areTypesCompatible(semanticType: string, physicalType: string): boolean {
  const s = semanticType.toUpperCase().replace(/\(.*\)/, '').trim()
  const p = physicalType.toUpperCase().replace(/\(.*\)/, '').trim()
  if (!s || !p || s === p) return true
  if (STRING_TYPES.has(s)) return true // Strings can represent almost any cast cleanly
  if (NUMERIC_TYPES.has(s)) return NUMERIC_TYPES.has(p)
  if (DATE_TYPES.has(s)) return DATE_TYPES.has(p)
  if (BOOL_TYPES.has(s)) return BOOL_TYPES.has(p) || NUMERIC_TYPES.has(p)
  return true
}

export function collectReferencedTableFqns(
  selectedTables: string[],
  draft: OntologyDraft,
): string[] {
  const fqns = new Set<string>()
  for (const t of selectedTables) if (t.trim()) fqns.add(t.trim())
  for (const obj of draft.objects) {
    if (obj.binding?.primaryTableFqn) fqns.add(obj.binding.primaryTableFqn.trim())
    for (const ext of obj.binding?.extensionTables ?? []) {
      if (ext.tableFqn) fqns.add(ext.tableFqn.trim())
    }
    for (const prop of obj.properties) {
      if (prop.binding?.tableFqn) fqns.add(prop.binding.tableFqn.trim())
    }
  }
  for (const link of draft.links) {
    if (link.binding?.bridgeTableFqn) fqns.add(link.binding.bridgeTableFqn.trim())
  }
  for (const m of draft.metrics) {
    for (const t of m.sourceTableFqns) if (t.trim()) fqns.add(t.trim())
  }
  for (const f of draft.businessFilters) {
    for (const t of f.sourceTableFqns) if (t.trim()) fqns.add(t.trim())
  }
  return Array.from(fqns)
}

function findColumn(table: CatalogTableDetail | undefined, colName: string): CatalogColumnDetail | null {
  if (!table || !colName.trim()) return null
  const needle = colName.trim().toLowerCase()
  return table.columns.find((c) => c.name.toLowerCase() === needle) ?? null
}

function findColumnAcrossObjectTables(
  obj: ObjectTypeSpec | undefined,
  colName: string,
  tableSchemas: Record<string, CatalogTableDetail>,
): { tableFqn: string; column: CatalogColumnDetail } | null {
  if (!obj?.binding?.primaryTableFqn) return null
  const candidateFqns = [
    obj.binding.primaryTableFqn,
    ...obj.binding.extensionTables.map((e) => e.tableFqn),
  ]
  for (const fqn of candidateFqns) {
    const col = findColumn(tableSchemas[fqn], colName)
    if (col) return { tableFqn: fqn, column: col }
  }
  return null
}

export function evaluateSchemaDrift(
  workspaceId: string,
  selectedTables: string[],
  draft: OntologyDraft,
  tableSchemas: Record<string, CatalogTableDetail>,
  missingTables: Set<string>,
  openMetadataConnected: boolean,
  connectionError?: string,
): SchemaDriftReport {
  const issues: DriftIssue[] = []
  let issueSeq = 0
  const push = (issue: Omit<DriftIssue, 'id'>) => {
    issues.push({ id: `drift_${++issueSeq}`, ...issue })
  }

  for (const fqn of selectedTables) {
    if (missingTables.has(fqn)) {
      push({
        entityKind: 'selectedTable',
        entityId: fqn,
        entityName: fqn,
        tableFqn: fqn,
        code: 'MISSING_TABLE',
        severity: 'error',
        message: `Selected catalog table "${fqn}" no longer exists in OpenMetadata.`,
      })
    }
  }

  const objById = new Map(draft.objects.map((o) => [o.id, o]))

  // 1. Check Objects + Extension tables + Properties
  for (const obj of draft.objects) {
    if (!obj.binding?.primaryTableFqn) {
      push({
        entityKind: 'object',
        entityId: obj.id,
        entityName: obj.displayName,
        code: 'UNBOUND_ENTITY',
        severity: 'warning',
        message: `Object Type "${obj.displayName}" is not bound to a primary OpenMetadata table.`,
      })
    } else {
      const primaryFqn = obj.binding.primaryTableFqn
      const primaryTable = tableSchemas[primaryFqn]
      if (!primaryTable) {
        push({
          entityKind: 'object',
          entityId: obj.id,
          entityName: obj.displayName,
          tableFqn: primaryFqn,
          code: 'MISSING_TABLE',
          severity: 'error',
          message: `Object "${obj.displayName}" primary table "${primaryFqn}" is missing in OpenMetadata.`,
        })
      }

      for (const ext of obj.binding.extensionTables) {
        const extTable = tableSchemas[ext.tableFqn]
        if (!extTable) {
          push({
            entityKind: 'object',
            entityId: obj.id,
            entityName: obj.displayName,
            tableFqn: ext.tableFqn,
            code: 'MISSING_TABLE',
            severity: 'error',
            message: `Object "${obj.displayName}" 1:1 extension table "${ext.tableFqn}" is missing in OpenMetadata.`,
          })
          continue
        }
        if (primaryTable && !findColumn(primaryTable, ext.primaryColumn)) {
          push({
            entityKind: 'object',
            entityId: obj.id,
            entityName: obj.displayName,
            tableFqn: primaryFqn,
            columnName: ext.primaryColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Extension join primary column "${ext.primaryColumn}" is missing on "${primaryFqn}".`,
          })
        }
        if (!findColumn(extTable, ext.extensionColumn)) {
          push({
            entityKind: 'object',
            entityId: obj.id,
            entityName: obj.displayName,
            tableFqn: ext.tableFqn,
            columnName: ext.extensionColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Extension join column "${ext.extensionColumn}" is missing on "${ext.tableFqn}".`,
          })
        }
      }
    }

    for (const prop of obj.properties) {
      if (!prop.binding) {
        push({
          entityKind: 'property',
          entityId: prop.id,
          parentObjectId: obj.id,
          entityName: `${obj.displayName}.${prop.displayName}`,
          code: 'UNBOUND_ENTITY',
          severity: 'warning',
          message: `Property "${obj.displayName}.${prop.displayName}" has no physical column or SQL expression binding.`,
        })
        continue
      }

      if (prop.binding.mode === 'column') {
        const targetFqn = prop.binding.tableFqn || obj.binding?.primaryTableFqn || ''
        const targetTable = targetFqn ? tableSchemas[targetFqn] : undefined
        if (!targetFqn || !targetTable) {
          push({
            entityKind: 'property',
            entityId: prop.id,
            parentObjectId: obj.id,
            entityName: `${obj.displayName}.${prop.displayName}`,
            tableFqn: targetFqn || undefined,
            columnName: prop.binding.columnName || undefined,
            code: 'MISSING_TABLE',
            severity: 'error',
            message: `Property "${obj.displayName}.${prop.displayName}" references missing table "${targetFqn}".`,
          })
          continue
        }
        const col = findColumn(targetTable, prop.binding.columnName)
        if (!col) {
          push({
            entityKind: 'property',
            entityId: prop.id,
            parentObjectId: obj.id,
            entityName: `${obj.displayName}.${prop.displayName}`,
            tableFqn: targetFqn,
            columnName: prop.binding.columnName,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Column "${prop.binding.columnName}" bound to "${obj.displayName}.${prop.displayName}" no longer exists on "${targetFqn}".`,
          })
        } else if (!areTypesCompatible(prop.dataType, col.dataType)) {
          push({
            entityKind: 'property',
            entityId: prop.id,
            parentObjectId: obj.id,
            entityName: `${obj.displayName}.${prop.displayName}`,
            tableFqn: targetFqn,
            columnName: col.name,
            code: 'INCOMPATIBLE_TYPE',
            severity: 'error',
            message: `Type drift on "${obj.displayName}.${prop.displayName}": semantic ${prop.dataType} is incompatible with physical ${col.dataType}.`,
          })
        }
      } else if (!prop.binding.sqlExpression.trim()) {
        push({
          entityKind: 'property',
          entityId: prop.id,
          parentObjectId: obj.id,
          entityName: `${obj.displayName}.${prop.displayName}`,
          code: 'UNBOUND_ENTITY',
          severity: 'warning',
          message: `Property "${obj.displayName}.${prop.displayName}" uses expression mode but sqlExpression is empty.`,
        })
      }
    }
  }

  // 2. Check Links
  for (const link of draft.links) {
    const srcObj = objById.get(link.sourceObjectId)
    const dstObj = objById.get(link.targetObjectId)
    if (!link.binding) {
      push({
        entityKind: 'link',
        entityId: link.id,
        entityName: link.displayName,
        code: 'UNBOUND_ENTITY',
        severity: 'warning',
        message: `Link "${link.displayName}" has no physical join binding configured.`,
      })
      continue
    }

    if (link.binding.mode === 'foreign_key') {
      if (link.binding.joinColumns.length === 0) {
        push({
          entityKind: 'link',
          entityId: link.id,
          entityName: link.displayName,
          code: 'UNBOUND_ENTITY',
          severity: 'warning',
          message: `Link "${link.displayName}" has no FK column pairs defined.`,
        })
      }
      for (const pair of link.binding.joinColumns) {
        if (srcObj?.binding?.primaryTableFqn && tableSchemas[srcObj.binding.primaryTableFqn]) {
          if (!findColumnAcrossObjectTables(srcObj, pair.sourceColumn, tableSchemas)) {
            push({
              entityKind: 'link',
              entityId: link.id,
              entityName: link.displayName,
              tableFqn: srcObj.binding.primaryTableFqn,
              columnName: pair.sourceColumn,
              code: 'MISSING_COLUMN',
              severity: 'error',
              message: `Link "${link.displayName}" source join column "${pair.sourceColumn}" is missing on "${srcObj.binding.primaryTableFqn}".`,
            })
          }
        }
        if (dstObj?.binding?.primaryTableFqn && tableSchemas[dstObj.binding.primaryTableFqn]) {
          if (!findColumnAcrossObjectTables(dstObj, pair.targetColumn, tableSchemas)) {
            push({
              entityKind: 'link',
              entityId: link.id,
              entityName: link.displayName,
              tableFqn: dstObj.binding.primaryTableFqn,
              columnName: pair.targetColumn,
              code: 'MISSING_COLUMN',
              severity: 'error',
              message: `Link "${link.displayName}" target join column "${pair.targetColumn}" is missing on "${dstObj.binding.primaryTableFqn}".`,
            })
          }
        }
      }
    } else {
      const bridgeFqn = link.binding.bridgeTableFqn
      const bridgeTable = bridgeFqn ? tableSchemas[bridgeFqn] : undefined
      if (!bridgeFqn || !bridgeTable) {
        push({
          entityKind: 'link',
          entityId: link.id,
          entityName: link.displayName,
          tableFqn: bridgeFqn || undefined,
          code: 'MISSING_TABLE',
          severity: 'error',
          message: `Link "${link.displayName}" bridge table "${bridgeFqn}" is missing in OpenMetadata.`,
        })
      } else {
        if (link.binding.bridgeSourceColumn && !findColumn(bridgeTable, link.binding.bridgeSourceColumn)) {
          push({
            entityKind: 'link',
            entityId: link.id,
            entityName: link.displayName,
            tableFqn: bridgeFqn,
            columnName: link.binding.bridgeSourceColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Bridge column "${link.binding.bridgeSourceColumn}" is missing on "${bridgeFqn}".`,
          })
        }
        if (link.binding.bridgeTargetColumn && !findColumn(bridgeTable, link.binding.bridgeTargetColumn)) {
          push({
            entityKind: 'link',
            entityId: link.id,
            entityName: link.displayName,
            tableFqn: bridgeFqn,
            columnName: link.binding.bridgeTargetColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Bridge column "${link.binding.bridgeTargetColumn}" is missing on "${bridgeFqn}".`,
          })
        }
      }
      if (link.binding.sourceKeyColumn && srcObj?.binding?.primaryTableFqn && tableSchemas[srcObj.binding.primaryTableFqn]) {
        if (!findColumnAcrossObjectTables(srcObj, link.binding.sourceKeyColumn, tableSchemas)) {
          push({
            entityKind: 'link',
            entityId: link.id,
            entityName: link.displayName,
            tableFqn: srcObj.binding.primaryTableFqn,
            columnName: link.binding.sourceKeyColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Link "${link.displayName}" source key "${link.binding.sourceKeyColumn}" is missing on "${srcObj.binding.primaryTableFqn}".`,
          })
        }
      }
      if (link.binding.targetKeyColumn && dstObj?.binding?.primaryTableFqn && tableSchemas[dstObj.binding.primaryTableFqn]) {
        if (!findColumnAcrossObjectTables(dstObj, link.binding.targetKeyColumn, tableSchemas)) {
          push({
            entityKind: 'link',
            entityId: link.id,
            entityName: link.displayName,
            tableFqn: dstObj.binding.primaryTableFqn,
            columnName: link.binding.targetKeyColumn,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Link "${link.displayName}" target key "${link.binding.targetKeyColumn}" is missing on "${dstObj.binding.primaryTableFqn}".`,
          })
        }
      }
    }
  }

  // Helper to verify sourceTableFqns & sourceColumnFqns for Metrics and Business Filters
  const checkSourceRefs = (
    entityKind: 'metric' | 'businessFilter',
    entityId: string,
    entityName: string,
    sourceTableFqns: string[],
    sourceColumnFqns: string[],
  ) => {
    if (sourceTableFqns.length === 0) {
      push({
        entityKind,
        entityId,
        entityName,
        code: 'UNBOUND_ENTITY',
        severity: 'warning',
        message: `${entityKind === 'metric' ? 'Metric' : 'Business Filter'} "${entityName}" has no physical source tables bound.`,
      })
      return
    }
    for (const fqn of sourceTableFqns) {
      if (!tableSchemas[fqn]) {
        push({
          entityKind,
          entityId,
          entityName,
          tableFqn: fqn,
          code: 'MISSING_TABLE',
          severity: 'error',
          message: `Bound source table "${fqn}" for "${entityName}" is missing in OpenMetadata.`,
        })
      }
    }
    for (const colRef of sourceColumnFqns) {
      const lastDot = colRef.lastIndexOf('.')
      if (lastDot > 0) {
        const tableFqn = colRef.slice(0, lastDot)
        const colName = colRef.slice(lastDot + 1)
        const tbl = tableSchemas[tableFqn]
        if (!tbl) {
          push({
            entityKind,
            entityId,
            entityName,
            tableFqn,
            columnName: colName,
            code: 'MISSING_TABLE',
            severity: 'error',
            message: `Bound column "${colRef}" references missing table "${tableFqn}".`,
          })
        } else if (!findColumn(tbl, colName)) {
          push({
            entityKind,
            entityId,
            entityName,
            tableFqn,
            columnName: colName,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Bound column "${colName}" for "${entityName}" no longer exists on "${tableFqn}".`,
          })
        }
      } else {
        const existsInAny = sourceTableFqns.some((t) => Boolean(findColumn(tableSchemas[t], colRef)))
        if (!existsInAny) {
          push({
            entityKind,
            entityId,
            entityName,
            columnName: colRef,
            code: 'MISSING_COLUMN',
            severity: 'error',
            message: `Bound column "${colRef}" for "${entityName}" was not found in its bound source tables.`,
          })
        }
      }
    }
  }

  for (const metric of draft.metrics) {
    checkSourceRefs('metric', metric.id, metric.displayName, metric.sourceTableFqns, metric.sourceColumnFqns)
  }

  for (const flt of draft.businessFilters) {
    checkSourceRefs(
      'businessFilter',
      flt.id,
      flt.displayName,
      flt.sourceTableFqns,
      flt.sourceColumnFqns,
    )
  }

  const totalErrors = issues.filter((i) => i.severity === 'error').length
  const totalWarnings = issues.filter((i) => i.severity === 'warning').length

  return {
    workspaceId,
    checkedAt: new Date().toISOString(),
    openMetadataConnected,
    ...(connectionError ? { connectionError } : {}),
    totalErrors,
    totalWarnings,
    issues,
    tableSchemas,
  }
}

export class SchemaDriftService {
  constructor(
    private readonly workspaces: OntologyWorkspaceService,
    private readonly omSettings: OpenMetadataSettingsService,
  ) {}

  async checkWorkspaceDrift(workspaceId: string): Promise<SchemaDriftReport> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const tableFqns = collectReferencedTableFqns(workspace.selectedTables, workspace.draft)

    let client
    try {
      client = await this.omSettings.getClient()
    } catch (error) {
      return evaluateSchemaDrift(
        workspaceId,
        workspace.selectedTables,
        workspace.draft,
        {},
        new Set(),
        false,
        error instanceof Error ? error.message : 'OpenMetadata is not configured.',
      )
    }

    const tableSchemas: Record<string, CatalogTableDetail> = {}
    const missingTables = new Set<string>()

    await Promise.all(
      tableFqns.map(async (fqn) => {
        try {
          tableSchemas[fqn] = await client.getTableDetail(fqn)
        } catch {
          missingTables.add(fqn)
        }
      }),
    )

    return evaluateSchemaDrift(
      workspaceId,
      workspace.selectedTables,
      workspace.draft,
      tableSchemas,
      missingTables,
      true,
    )
  }
}
