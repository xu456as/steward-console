import {
  CUSTOM_OPTION_ID,
  CUSTOM_OPTION_LABEL,
  catalogTableDetailSchema,
  catalogTablesResponseSchema,
  catalogTreeResponseSchema,
  computeOntologyDiff,
  copilotSessionSchema,
  copilotTurnResponseSchema,
  createEmptyDraft,
  createSandboxSessionInputSchema,
  createVersionInputSchema,
  createWorkspaceInputSchema,
  dataAgentConfigResponseSchema,
  dataAgentTestResultSchema,
  ensureCustomOption,
  hasEkbReference,
  healthCheckResponseSchema,
  ontologyDraftSchema,
  ontologyProposalBatchSchema,
  ontologyVersionRecordSchema,
  ontologyWorkspaceDetailSchema,
  ontologyWorkspaceSummarySchema,
  openMetadataConfigResponseSchema,
  openMetadataTestResultSchema,
  prePublishValidationReportSchema,
  resolveProposalBatch,
  sandboxSessionSchema,
  sandboxTraceSchema,
  schemaDriftReportSchema,
  versionDiffResultSchema,
  workspaceSkillSchema,
  type BusinessFilterSpec,
  type CatalogColumnDetail,
  type CatalogTableDetail,
  type CatalogTablesResponse,
  type CatalogTreeResponse,
  type CopilotSession,
  type CopilotStreamEvent,
  type CopilotToolEvent,
  type CopilotTurnInput,
  type CopilotTurnResponse,
  type CreateSandboxSessionInput,
  type CreateVersionInput,
  type CreateWorkspaceInput,
  type DataAgentConfigResponse,
  type DataAgentTestResult,
  type DriftIssue,
  type HealthCheckResponse,
  type LinkTypeSpec,
  type MetricSpec,
  type MultipleChoiceQuestion,
  type ObjectTypeSpec,
  type OntologyDraft,
  type OntologyProposalBatch,
  type OntologyVersionRecord,
  type OntologyWorkspaceDetail,
  type OntologyWorkspaceSummary,
  type OpenMetadataConfigResponse,
  type OpenMetadataTestResult,
  type PrePublishValidationReport,
  type ProposalItem,
  type SandboxQueryInput,
  type SandboxSession,
  type SandboxStreamEvent,
  type SandboxTrace,
  type SaveDataAgentConfigInput,
  type SaveOpenMetadataConfigInput,
  type SchemaDriftReport,
  type TableCluster,
  type UpdateWorkspaceInput,
  type ValidationIssue,
  type VersionDiffResult,
  type WorkspaceSkill,
} from '@shared'
import { ApiError } from '../http'
import type { CatalogTableSearchParams } from '../studioApi'
import {
  createInitialCopilotSessions,
  createInitialSandboxSessions,
  createInitialVersions,
  createInitialWorkspaces,
  initialDataAgentConfig,
  initialOpenMetadataConfig,
  mockCatalogDomains,
  mockCatalogServices,
  mockCatalogTables,
} from './studioData'
import { buildRichMockSandboxTrace, streamTraceWorkflowEvents } from './sandboxEngine'

const startedAt = Date.now()
let idSeq = 100
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${++idSeq}`

/**
 * JSON round-trip clone matching real HTTP transport behavior and safely stripping
 * any Vue 3 reactive Proxy wrappers that would cause structuredClone() to throw DataCloneError.
 */
function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

const delay = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

// ================= In-Memory Demo State =================

interface MockStudioState {
  omConfig: OpenMetadataConfigResponse
  daConfig: DataAgentConfigResponse
  workspaces: Map<string, OntologyWorkspaceDetail>
  proposals: Map<string, OntologyProposalBatch>
  copilotSessions: Map<string, CopilotSession>
  versions: Map<string, OntologyVersionRecord[]>
  sandboxSessions: Map<string, SandboxSession[]>
  sandboxHistory: Map<string, SandboxTrace[]>
  activeStreams: Map<string, AbortController>
}

function createInitialState(): MockStudioState {
  const workspaces = new Map<string, OntologyWorkspaceDetail>()
  for (const ws of createInitialWorkspaces()) {
    workspaces.set(ws.id, ws)
  }

  const versions = new Map<string, OntologyVersionRecord[]>()
  for (const [wsId, list] of Object.entries(createInitialVersions())) {
    versions.set(wsId, list)
  }

  const copilotSessions = new Map<string, CopilotSession>()
  for (const [wsId, session] of Object.entries(createInitialCopilotSessions())) {
    copilotSessions.set(wsId, session)
  }

  const sandboxSessions = new Map<string, SandboxSession[]>()
  const sandboxHistory = new Map<string, SandboxTrace[]>()

  return {
    omConfig: cloneData(initialOpenMetadataConfig),
    daConfig: cloneData(initialDataAgentConfig),
    workspaces,
    proposals: new Map(),
    copilotSessions,
    versions,
    sandboxSessions,
    sandboxHistory,
    activeStreams: new Map(),
  }
}

const GLOBAL_MOCK_STATE_KEY = '__steward_console_mock_studio_state__'
const SEEDED_SANDBOX_SESSION_IDS = new Set(
  Object.values(createInitialSandboxSessions())
    .flat()
    .map((s) => s.id),
)

function getOrCreateMockState(): MockStudioState {
  const holder = globalThis as Record<string, unknown>
  if (import.meta.hot && holder[GLOBAL_MOCK_STATE_KEY]) {
    const existing = holder[GLOBAL_MOCK_STATE_KEY] as MockStudioState
    for (const [wsId, list] of existing.sandboxSessions.entries()) {
      const filtered = list.filter((s) => !SEEDED_SANDBOX_SESSION_IDS.has(s.id))
      if (filtered.length !== list.length) {
        existing.sandboxSessions.set(wsId, filtered)
      }
    }
    for (const [wsId, traces] of existing.sandboxHistory.entries()) {
      const filtered = traces.filter(
        (t) => !t.sessionId || !SEEDED_SANDBOX_SESSION_IDS.has(t.sessionId),
      )
      if (filtered.length !== traces.length) {
        existing.sandboxHistory.set(wsId, filtered)
      }
    }
    return existing
  }
  const fresh = createInitialState()
  if (import.meta.hot) {
    holder[GLOBAL_MOCK_STATE_KEY] = fresh
  }
  return fresh
}

let state: MockStudioState = getOrCreateMockState()

export function resetMockStudioState(): void {
  for (const ctrl of state.activeStreams.values()) {
    ctrl.abort()
  }
  state = createInitialState()
  if (import.meta.hot) {
    ;(globalThis as Record<string, unknown>)[GLOBAL_MOCK_STATE_KEY] = state
  }
}

// ================= Helpers =================

const catalogTableByFqn = new Map<string, CatalogTableDetail>(
  mockCatalogTables.map((t) => [t.fullyQualifiedName, t]),
)

function maskSecret(token: string): string {
  const clean = token.trim()
  if (clean.length <= 6) return '••••••'
  return `${clean.slice(0, 3)}••••${clean.slice(-4)}`
}

function requireWorkspace(workspaceId: string): OntologyWorkspaceDetail {
  const ws = state.workspaces.get(workspaceId)
  if (!ws) {
    throw new ApiError(`Ontology workspace "${workspaceId}" was not found.`, 404)
  }
  return ws
}

function syncWorkspaceCounts(ws: OntologyWorkspaceDetail): OntologyWorkspaceDetail {
  const pending = state.proposals.get(ws.id)
  const pendingCount = pending ? pending.items.filter((i) => i.status === 'pending').length : 0
  const verList = state.versions.get(ws.id) ?? []
  const activeVer = ws.activeVersionId
    ? (verList.find((v) => v.id === ws.activeVersionId) ?? null)
    : null

  ws.selectedTablesCount = ws.selectedTables.length
  ws.skillsCount = ws.skills.length
  ws.enabledSkillsCount = ws.skills.filter((s) => s.enabled).length
  ws.objectCount = ws.draft.objects.length
  ws.linkCount = ws.draft.links.length
  ws.metricCount = ws.draft.metrics.length
  ws.filterCount = ws.draft.businessFilters.length
  ws.pendingProposalCount = pendingCount
  ws.activeVersionNumber = activeVer ? activeVer.versionNumber : null
  return ws
}

function toSummary(detail: OntologyWorkspaceDetail): OntologyWorkspaceSummary {
  syncWorkspaceCounts(detail)
  return ontologyWorkspaceSummarySchema.parse({
    id: detail.id,
    name: detail.name,
    description: detail.description,
    primaryDomainFqn: detail.primaryDomainFqn,
    selectedTablesCount: detail.selectedTablesCount,
    skillsCount: detail.skillsCount,
    enabledSkillsCount: detail.enabledSkillsCount,
    objectCount: detail.objectCount,
    linkCount: detail.linkCount,
    metricCount: detail.metricCount,
    filterCount: detail.filterCount,
    activeVersionId: detail.activeVersionId,
    activeVersionNumber: detail.activeVersionNumber,
    pendingProposalCount: detail.pendingProposalCount,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  })
}

function assertDraftReferentialIntegrity(draft: OntologyDraft): void {
  const objectIds = new Set<string>()
  for (const obj of draft.objects) {
    if (objectIds.has(obj.id)) {
      throw new ApiError(`Duplicate Object Type ID "${obj.id}".`, 400)
    }
    objectIds.add(obj.id)
  }
  for (const link of draft.links) {
    if (!objectIds.has(link.sourceObjectId)) {
      throw new ApiError(
        `Link "${link.displayName}" references missing source Object Type "${link.sourceObjectId}".`,
        400,
      )
    }
    if (!objectIds.has(link.targetObjectId)) {
      throw new ApiError(
        `Link "${link.displayName}" references missing target Object Type "${link.targetObjectId}".`,
        400,
      )
    }
  }
  for (const filter of draft.businessFilters) {
    if (!objectIds.has(filter.objectTypeId)) {
      throw new ApiError(
        `Business Filter "${filter.displayName}" references missing Object Type "${filter.objectTypeId}".`,
        400,
      )
    }
  }
  for (const metric of draft.metrics) {
    if (metric.objectTypeId && !objectIds.has(metric.objectTypeId)) {
      throw new ApiError(
        `Metric "${metric.displayName}" references missing Object Type "${metric.objectTypeId}".`,
        400,
      )
    }
  }
}

// ================= Schema Drift Evaluator =================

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

function areTypesCompatible(semanticType: string, physicalType: string): boolean {
  const s = semanticType.toUpperCase().replace(/\(.*\)/, '').trim()
  const p = physicalType.toUpperCase().replace(/\(.*\)/, '').trim()
  if (!s || !p || s === p) return true
  if (STRING_TYPES.has(s)) return true
  if (NUMERIC_TYPES.has(s)) return NUMERIC_TYPES.has(p)
  if (DATE_TYPES.has(s)) return DATE_TYPES.has(p)
  if (BOOL_TYPES.has(s)) return BOOL_TYPES.has(p) || NUMERIC_TYPES.has(p)
  return true
}

function collectReferencedTableFqns(selectedTables: string[], draft: OntologyDraft): string[] {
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
): boolean {
  if (!obj?.binding?.primaryTableFqn) return false
  const fqns = [obj.binding.primaryTableFqn, ...obj.binding.extensionTables.map((e) => e.tableFqn)]
  return fqns.some((fqn) => Boolean(findColumn(tableSchemas[fqn], colName)))
}

function computeWorkspaceDrift(ws: OntologyWorkspaceDetail): SchemaDriftReport {
  const tableFqns = collectReferencedTableFqns(ws.selectedTables, ws.draft)
  const tableSchemas: Record<string, CatalogTableDetail> = {}
  const missingTables = new Set<string>()

  if (!state.omConfig.configured) {
    return schemaDriftReportSchema.parse({
      workspaceId: ws.id,
      checkedAt: new Date().toISOString(),
      openMetadataConnected: false,
      connectionError: 'OpenMetadata is not configured.',
      totalErrors: 0,
      totalWarnings: 0,
      issues: [],
      tableSchemas: {},
    })
  }

  for (const fqn of tableFqns) {
    const tbl = catalogTableByFqn.get(fqn)
    if (tbl) tableSchemas[fqn] = cloneData(tbl)
    else missingTables.add(fqn)
  }

  const issues: DriftIssue[] = []
  let seq = 0
  const push = (issue: Omit<DriftIssue, 'id'>) => {
    issues.push({ id: `drift_${++seq}`, ...issue })
  }

  for (const fqn of ws.selectedTables) {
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

  const objById = new Map(ws.draft.objects.map((o) => [o.id, o]))

  for (const obj of ws.draft.objects) {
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

  for (const link of ws.draft.links) {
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
        if (
          srcObj?.binding?.primaryTableFqn &&
          tableSchemas[srcObj.binding.primaryTableFqn] &&
          !findColumnAcrossObjectTables(srcObj, pair.sourceColumn, tableSchemas)
        ) {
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
        if (
          dstObj?.binding?.primaryTableFqn &&
          tableSchemas[dstObj.binding.primaryTableFqn] &&
          !findColumnAcrossObjectTables(dstObj, pair.targetColumn, tableSchemas)
        ) {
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
    }
  }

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
      }
    }
  }

  for (const m of ws.draft.metrics) {
    checkSourceRefs('metric', m.id, m.displayName, m.sourceTableFqns, m.sourceColumnFqns)
  }
  for (const f of ws.draft.businessFilters) {
    checkSourceRefs('businessFilter', f.id, f.displayName, f.sourceTableFqns, f.sourceColumnFqns)
  }

  return schemaDriftReportSchema.parse({
    workspaceId: ws.id,
    checkedAt: new Date().toISOString(),
    openMetadataConnected: true,
    totalErrors: issues.filter((i) => i.severity === 'error').length,
    totalWarnings: issues.filter((i) => i.severity === 'warning').length,
    issues,
    tableSchemas,
  })
}

// ================= Browser-Safe SQL Expression & Query Validator =================

const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'and', 'or', 'not', 'in', 'is', 'null', 'true', 'false',
  'case', 'when', 'then', 'else', 'end', 'as', 'distinct', 'sum', 'count', 'avg', 'min', 'max',
  'coalesce', 'cast', 'between', 'like', 'ilike', 'exists', 'having', 'group', 'order', 'by',
  'asc', 'desc', 'limit', 'offset', 'join', 'left', 'right', 'inner', 'outer', 'on', 'using',
  'decimal', 'int', 'integer', 'varchar', 'float', 'double', 'numeric', 'date', 'timestamp',
])

function hasBalancedParens(sql: string): boolean {
  let depth = 0
  let inSingle = false
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle
      continue
    }
    if (inSingle) continue
    if (ch === '(') depth += 1
    if (ch === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0 && !inSingle
}

function validateSqlExpressionLight(
  sql: string,
  knownColumns: Set<string>,
  knownTableNames: Set<string>,
): { validSyntax: boolean; error?: string; unknownColumns: string[] } {
  const trimmed = sql.trim()
  if (!trimmed) {
    return { validSyntax: false, error: 'SQL expression cannot be empty.', unknownColumns: [] }
  }
  if (!hasBalancedParens(trimmed)) {
    return { validSyntax: false, error: 'Unbalanced parentheses or quotes in SQL expression.', unknownColumns: [] }
  }

  // Strip string literals before scanning identifiers
  const withoutStrings = trimmed.replace(/'[^']*'/g, ' ')
  const unknownColumns: string[] = []

  if (knownColumns.size > 0) {
    // Check qualified refs (table.column) first
    const qualifiedMatches = withoutStrings.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g)
    const seen = new Set<string>()
    for (const m of qualifiedMatches) {
      const col = m[2].toLowerCase()
      if (!SQL_KEYWORDS.has(col) && !knownColumns.has(col) && !seen.has(col)) {
        seen.add(col)
        unknownColumns.push(col)
      }
    }

    // Check bare identifiers that aren't table names, SQL keywords, or function calls
    const strippedQualified = withoutStrings.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\.[a-zA-Z_][a-zA-Z0-9_]*\b/g, ' ')
    const identMatches = strippedQualified.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b(?!\s*\()/g)
    for (const m of identMatches) {
      const ident = m[1].toLowerCase()
      if (
        !SQL_KEYWORDS.has(ident) &&
        !knownTableNames.has(ident) &&
        !knownColumns.has(ident) &&
        !seen.has(ident)
      ) {
        seen.add(ident)
        unknownColumns.push(ident)
      }
    }
  }

  return { validSyntax: true, unknownColumns }
}

// ================= Pre-Publish Validation =================

function computePrePublishValidation(ws: OntologyWorkspaceDetail): PrePublishValidationReport {
  syncWorkspaceCounts(ws)
  const driftReport = computeWorkspaceDrift(ws)
  const blockingErrors: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []
  let seq = 0

  const addError = (issue: Omit<ValidationIssue, 'id' | 'severity'>) => {
    blockingErrors.push({ id: `val_err_${++seq}`, severity: 'error', ...issue })
  }
  const addWarning = (issue: Omit<ValidationIssue, 'id' | 'severity'>) => {
    warnings.push({ id: `val_warn_${++seq}`, severity: 'warning', ...issue })
  }

  if (ws.pendingProposalCount > 0) {
    addError({
      code: 'PENDING_PROPOSALS',
      entityKind: 'proposal',
      entityId: null,
      parentObjectId: null,
      entityName: 'Pending AI Proposals',
      message: `There are ${ws.pendingProposalCount} unresolved AI proposal item(s). Accept or reject all pending proposals before publishing.`,
    })
  }

  for (const drift of driftReport.issues) {
    if (drift.severity === 'error') {
      addError({
        code: 'SCHEMA_DRIFT',
        entityKind: drift.entityKind === 'selectedTable' ? 'workspace' : drift.entityKind,
        entityId: drift.entityId,
        parentObjectId: drift.parentObjectId ?? null,
        entityName: drift.entityName,
        message: drift.message,
      })
    }
  }

  const objById = new Map(ws.draft.objects.map((o) => [o.id, o]))

  for (const obj of ws.draft.objects) {
    if (!obj.binding?.primaryTableFqn?.trim()) {
      addError({
        code: 'MISSING_PRIMARY_TABLE',
        entityKind: 'object',
        entityId: obj.id,
        parentObjectId: null,
        entityName: obj.displayName,
        message: `Object Type "${obj.displayName}" lacks a bound primary OpenMetadata table.`,
      })
    }
    if (!obj.properties.some((p) => p.isPrimaryKey)) {
      addError({
        code: 'MISSING_PRIMARY_KEY',
        entityKind: 'object',
        entityId: obj.id,
        parentObjectId: null,
        entityName: obj.displayName,
        message: `Object Type "${obj.displayName}" has no Primary Key property designated.`,
      })
    }
    if (!obj.description.trim() || obj.synonyms.length === 0) {
      addWarning({
        code: 'MISSING_DOCUMENTATION',
        entityKind: 'object',
        entityId: obj.id,
        parentObjectId: null,
        entityName: obj.displayName,
        message: `Object Type "${obj.displayName}" is missing a business description or search synonyms.`,
      })
    }
    for (const prop of obj.properties) {
      const isBound =
        prop.binding &&
        ((prop.binding.mode === 'column' && prop.binding.columnName.trim().length > 0) ||
          (prop.binding.mode === 'expression' && prop.binding.sqlExpression.trim().length > 0))
      if (!isBound) {
        addWarning({
          code: 'UNBOUND_PROPERTY',
          entityKind: 'property',
          entityId: prop.id,
          parentObjectId: obj.id,
          entityName: `${obj.displayName}.${prop.displayName}`,
          message: `Property "${obj.displayName}.${prop.displayName}" has no physical column or SQL expression binding.`,
        })
      }
    }
  }

  for (const link of ws.draft.links) {
    if (!objById.has(link.sourceObjectId) || !objById.has(link.targetObjectId)) {
      addError({
        code: 'INVALID_LINK_ENDPOINTS',
        entityKind: 'link',
        entityId: link.id,
        parentObjectId: null,
        entityName: link.displayName,
        message: `Link "${link.displayName}" references missing source or target Object Type.`,
      })
    }
    const b = link.binding
    const hasFk =
      b?.mode === 'foreign_key' &&
      b.joinColumns.some((p) => p.sourceColumn.trim() && p.targetColumn.trim())
    const hasBridge =
      b?.mode === 'bridge_table' &&
      Boolean(
        b.bridgeTableFqn.trim() &&
          b.sourceKeyColumn.trim() &&
          b.bridgeSourceColumn.trim() &&
          b.bridgeTargetColumn.trim() &&
          b.targetKeyColumn.trim(),
      )
    if (!hasFk && !hasBridge) {
      addError({
        code: 'MISSING_LINK_BINDING',
        entityKind: 'link',
        entityId: link.id,
        parentObjectId: null,
        entityName: link.displayName,
        message: `Link "${link.displayName}" is missing physical FK column pairs or M:N bridge join columns.`,
      })
    }
  }

  const collectKnown = (tableFqns: string[], fallbackObjId?: string | null) => {
    const fqns = new Set(tableFqns)
    if (fallbackObjId) {
      const obj = objById.get(fallbackObjId)
      if (obj?.binding?.primaryTableFqn) fqns.add(obj.binding.primaryTableFqn)
      for (const ext of obj?.binding?.extensionTables ?? []) fqns.add(ext.tableFqn)
    }
    const cols = new Set<string>()
    const tblNames = new Set<string>()
    for (const fqn of fqns) {
      const tbl = driftReport.tableSchemas[fqn]
      if (!tbl) continue
      tblNames.add(tbl.name.toLowerCase())
      for (const c of tbl.columns) cols.add(c.name.toLowerCase())
    }
    return { cols, tblNames }
  }

  for (const metric of ws.draft.metrics) {
    const { cols, tblNames } = collectKnown(metric.sourceTableFqns, metric.objectTypeId)
    const check = validateSqlExpressionLight(metric.sqlExpression, cols, tblNames)
    if (!check.validSyntax) {
      addError({
        code: 'INVALID_SQL_SYNTAX',
        entityKind: 'metric',
        entityId: metric.id,
        parentObjectId: metric.objectTypeId,
        entityName: metric.displayName,
        message: `Metric "${metric.displayName}" has invalid SQL syntax: ${check.error}`,
      })
    } else if (check.unknownColumns.length > 0) {
      addError({
        code: 'UNKNOWN_SQL_REFERENCE',
        entityKind: 'metric',
        entityId: metric.id,
        parentObjectId: metric.objectTypeId,
        entityName: metric.displayName,
        message: `Metric "${metric.displayName}" references unknown column(s): ${check.unknownColumns.join(', ')}.`,
      })
    }
    if (!metric.description.trim()) {
      addWarning({
        code: 'MISSING_DOCUMENTATION',
        entityKind: 'metric',
        entityId: metric.id,
        parentObjectId: metric.objectTypeId,
        entityName: metric.displayName,
        message: `Metric "${metric.displayName}" has no business description.`,
      })
    }
  }

  for (const flt of ws.draft.businessFilters) {
    const { cols, tblNames } = collectKnown(flt.sourceTableFqns, flt.objectTypeId)
    const check = validateSqlExpressionLight(flt.whereSql, cols, tblNames)
    if (!check.validSyntax) {
      addError({
        code: 'INVALID_SQL_SYNTAX',
        entityKind: 'businessFilter',
        entityId: flt.id,
        parentObjectId: flt.objectTypeId,
        entityName: flt.displayName,
        message: `Business Filter "${flt.displayName}" has invalid WHERE SQL syntax: ${check.error}`,
      })
    } else if (check.unknownColumns.length > 0) {
      addError({
        code: 'UNKNOWN_SQL_REFERENCE',
        entityKind: 'businessFilter',
        entityId: flt.id,
        parentObjectId: flt.objectTypeId,
        entityName: flt.displayName,
        message: `Business Filter "${flt.displayName}" references unknown column(s): ${check.unknownColumns.join(', ')}.`,
      })
    }
  }

  return prePublishValidationReportSchema.parse({
    workspaceId: ws.id,
    checkedAt: new Date().toISOString(),
    canPublish: blockingErrors.length === 0,
    requiresWarningConfirmation: blockingErrors.length === 0 && warnings.length > 0,
    blockingErrors,
    warnings,
  })
}

// ================= Proposal Synthesis & Copilot Helpers =================

function titleCase(snake: string): string {
  return snake
    .replace(/^obj_|^src_|^v_|^link_/i, '')
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

function slugifyApiName(raw: string, fallback = 'custom_item'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36)
  return cleaned || fallback
}

function isBridgeCatalogTable(tbl: CatalogTableDetail): boolean {
  const fkCount = tbl.columns.filter((c) => c.isForeignKey && c.foreignKeyTarget).length
  return (
    tbl.schemaName === 'aml_ontology_links' ||
    /^link_/i.test(tbl.name) ||
    (fkCount >= 2 && tbl.columns.length <= 5)
  )
}

function buildObjectFromCatalogTable(
  tbl: CatalogTableDetail,
  offset: number,
  overrides?: { id?: string; apiName?: string; displayName?: string },
): ObjectTypeSpec {
  const displayName = overrides?.displayName ?? titleCase(tbl.name)
  const apiName = overrides?.apiName ?? tbl.name.replace(/^obj_|^v_/i, '').toLowerCase()
  const objId = overrides?.id ?? `obj_${apiName}`

  return {
    id: objId,
    apiName,
    displayName,
    description: tbl.description || `${displayName} entity derived from ${tbl.name}.`,
    synonyms: [displayName, tbl.name],
    binding: {
      primaryTableFqn: tbl.fullyQualifiedName,
      rowFilterSql: '',
      extensionTables: [],
    },
    position: {
      x: 80 + (offset % 3) * 330,
      y: 80 + Math.floor(offset / 3) * 240,
    },
    properties: tbl.columns.map((c, cIdx) => ({
      id: `prop_${apiName}_${c.name}`,
      apiName: c.name.toLowerCase(),
      displayName: titleCase(c.name),
      dataType: c.dataType.toUpperCase() === 'VARCHAR' ? 'STRING' : c.dataType.toUpperCase(),
      description: c.description || '',
      isPrimaryKey: c.isPrimaryKey || cIdx === 0,
      isTitle:
        !c.isPrimaryKey &&
        (c.name.includes('name') ||
          c.name.includes('title') ||
          c.name.includes('type') ||
          c.name.includes('code')),
      synonyms: [],
      enumDescriptions:
        !c.isPiiSensitive && c.sampleValues.length > 0 && c.sampleValues.length <= 6
          ? c.sampleValues.map((v) => ({ value: v, description: `Observed value: ${v}` }))
          : [],
      binding: {
        mode: 'column',
        tableFqn: tbl.fullyQualifiedName,
        columnName: c.name,
        sqlExpression: '',
      },
    })),
  }
}

interface SemanticFkTemplate {
  childTableSuffix: string
  fkColumn: string
  parentTableSuffix: string
  flipToParentSource: boolean
  id: string
  apiName: string
  displayName: string
  cardinality: LinkTypeSpec['cardinality']
  description: string
}

const SEMANTIC_FK_TEMPLATES: SemanticFkTemplate[] = [
  {
    childTableSuffix: '.obj_account',
    fkColumn: 'customer_id',
    parentTableSuffix: '.obj_customer',
    flipToParentSource: true,
    id: 'lnk_owns_account',
    apiName: 'owns_account',
    displayName: 'Owns Account',
    cardinality: '1:N',
    description: 'Links a Customer to the deposit and settlement Accounts they own.',
  },
  {
    childTableSuffix: '.obj_transaction',
    fkColumn: 'from_account_id',
    parentTableSuffix: '.obj_account',
    flipToParentSource: true,
    id: 'lnk_initiates_txn',
    apiName: 'initiates_txn',
    displayName: 'Initiates Transaction',
    cardinality: '1:N',
    description: 'Links an originating debit Account to its settled Transactions.',
  },
  {
    childTableSuffix: '.obj_transaction',
    fkColumn: 'counterparty_id',
    parentTableSuffix: '.obj_counterparty',
    flipToParentSource: false,
    id: 'lnk_paid_to_counterparty',
    apiName: 'paid_to_counterparty',
    displayName: 'Paid To Counterparty',
    cardinality: '1:N',
    description: 'Links a Transaction to its external Counterparty beneficiary or originator.',
  },
  {
    childTableSuffix: '.obj_aml_alert',
    fkColumn: 'customer_id',
    parentTableSuffix: '.obj_customer',
    flipToParentSource: true,
    id: 'lnk_has_aml_alert',
    apiName: 'has_aml_alert',
    displayName: 'Has AML Alert',
    cardinality: '1:N',
    description: 'Links a Customer subject to triggered AML monitoring Alerts.',
  },
  {
    childTableSuffix: '.obj_investigation_case',
    fkColumn: 'primary_customer_id',
    parentTableSuffix: '.obj_customer',
    flipToParentSource: true,
    id: 'lnk_subject_of_case',
    apiName: 'subject_of_case',
    displayName: 'Subject Of Case',
    cardinality: '1:N',
    description: 'Links a primary Customer subject to formal FIU Investigation Cases.',
  },
  {
    childTableSuffix: '.obj_str_report',
    fkColumn: 'case_id',
    parentTableSuffix: '.obj_investigation_case',
    flipToParentSource: true,
    id: 'lnk_escalated_to_str',
    apiName: 'escalated_to_str',
    displayName: 'Escalated To STR',
    cardinality: '1:N',
    description: 'Links an FIU Investigation Case to its regulatory STR/SAR filing.',
  },
  {
    childTableSuffix: '.loans',
    fkColumn: 'customer_id',
    parentTableSuffix: '.customers',
    flipToParentSource: false,
    id: 'lnk_borrowed_by',
    apiName: 'borrowed_by',
    displayName: 'Borrowed By',
    cardinality: '1:N',
    description: 'Links each Loan contract to its primary borrower Customer.',
  },
  {
    childTableSuffix: '.v_repayment_schedule',
    fkColumn: 'loan_id',
    parentTableSuffix: '.loans',
    flipToParentSource: true,
    id: 'lnk_has_repayments',
    apiName: 'has_repayments',
    displayName: 'Has Repayments',
    cardinality: '1:N',
    description: 'Links a Loan contract to its scheduled repayment installments.',
  },
  {
    childTableSuffix: '.loan_collaterals',
    fkColumn: 'loan_id',
    parentTableSuffix: '.loans',
    flipToParentSource: true,
    id: 'lnk_secured_by_collateral',
    apiName: 'secured_by_collateral',
    displayName: 'Secured By Collateral',
    cardinality: '1:N',
    description: 'Links a Loan contract to its pledged Collateral assets.',
  },
]

interface SemanticBridgeTemplate {
  bridgeTableSuffix: string
  id: string
  apiName: string
  displayName: string
  description: string
  flipEndpoints?: boolean
}

const SEMANTIC_BRIDGE_TEMPLATES: SemanticBridgeTemplate[] = [
  {
    bridgeTableSuffix: '.link_alert_transaction',
    id: 'lnk_triggers_alert',
    apiName: 'triggers_alert',
    displayName: 'Triggers Alert',
    description: 'M:N bridge connecting supporting Transactions to triggered AML Alerts.',
    flipEndpoints: true,
  },
  {
    bridgeTableSuffix: '.link_beneficial_ownership',
    id: 'lnk_beneficial_owner_of',
    apiName: 'beneficial_owner_of',
    displayName: 'Beneficial Owner Of',
    description: 'M:N UBO graph edge mapping natural-person Customers to corporate Customers.',
  },
  {
    bridgeTableSuffix: '.link_case_alert',
    id: 'lnk_aggregated_into_case',
    apiName: 'aggregated_into_case',
    displayName: 'Aggregated Into Case',
    description: 'M:N bridge consolidating correlated AML Alerts into FIU Investigation Cases.',
    flipEndpoints: true,
  },
  {
    bridgeTableSuffix: '.link_customer_device',
    id: 'lnk_uses_device',
    apiName: 'uses_device',
    displayName: 'Uses Device',
    description: 'M:N bridge capturing Customers authenticating from shared digital Devices.',
  },
  {
    bridgeTableSuffix: '.link_entity_watchlist_hit',
    id: 'lnk_matches_watchlist',
    apiName: 'matches_watchlist',
    displayName: 'Matches Watchlist',
    description: 'M:N sanctions screening bridge linking Customers to Watchlist Entities.',
  },
]

function linkSignatureKey(link: LinkTypeSpec): string {
  const b = link.binding
  if (b?.mode === 'bridge_table' && b.bridgeTableFqn) {
    return `bridge:${b.bridgeTableFqn}:${link.sourceObjectId}:${link.targetObjectId}`
  }
  const cols = (b?.joinColumns ?? [])
    .map((p) => `${p.sourceColumn.toLowerCase()}=${p.targetColumn.toLowerCase()}`)
    .sort()
    .join(',')
  const pair = [link.sourceObjectId, link.targetObjectId].sort().join('<->')
  return `fk:${pair}:${cols}`
}

function buildCollateralBundle(ws: OntologyWorkspaceDetail): {
  obj: ObjectTypeSpec
  link: LinkTypeSpec
  metric: MetricSpec
} | null {
  const colTbl = catalogTableByFqn.get('prod_pg.core_bank.lending.loan_collaterals')
  const loanObj = ws.draft.objects.find(
    (o) => o.id === 'obj_loan' || o.binding?.primaryTableFqn === 'prod_pg.core_bank.lending.loans',
  )
  if (!colTbl || !loanObj) return null

  const collateralObj: ObjectTypeSpec = {
    id: 'obj_collateral',
    apiName: 'loan_collateral',
    displayName: 'Loan Collateral',
    description: 'Pledged collateral asset and appraised valuation securing a Loan contract.',
    synonyms: ['Collateral', 'Pledged Asset', 'Security'],
    binding: {
      primaryTableFqn: colTbl.fullyQualifiedName,
      rowFilterSql: '',
      extensionTables: [],
    },
    position: { x: 640, y: 340 },
    properties: [
      {
        id: 'prop_col_id',
        apiName: 'collateral_id',
        displayName: 'Collateral ID',
        dataType: 'STRING',
        description: 'Unique collateral identifier.',
        isPrimaryKey: true,
        isTitle: false,
        synonyms: [],
        enumDescriptions: [],
        binding: { mode: 'column', tableFqn: colTbl.fullyQualifiedName, columnName: 'collateral_id', sqlExpression: '' },
      },
      {
        id: 'prop_col_loan_id',
        apiName: 'loan_id',
        displayName: 'Loan ID',
        dataType: 'STRING',
        description: 'Secured Loan FK.',
        isPrimaryKey: false,
        isTitle: false,
        synonyms: [],
        enumDescriptions: [],
        binding: { mode: 'column', tableFqn: colTbl.fullyQualifiedName, columnName: 'loan_id', sqlExpression: '' },
      },
      {
        id: 'prop_col_type',
        apiName: 'asset_type',
        displayName: 'Asset Type',
        dataType: 'STRING',
        description: 'Collateral asset category.',
        isPrimaryKey: false,
        isTitle: true,
        synonyms: ['Asset Category'],
        enumDescriptions: [
          { value: 'REAL_ESTATE', description: 'Property or land mortgage.' },
          { value: 'VEHICLE', description: 'Auto collateral.' },
          { value: 'SECURITIES', description: 'Marketable securities.' },
          { value: 'CASH_DEPOSIT', description: 'Pledged cash deposit.' },
        ],
        binding: { mode: 'column', tableFqn: colTbl.fullyQualifiedName, columnName: 'asset_type', sqlExpression: '' },
      },
      {
        id: 'prop_col_val',
        apiName: 'appraised_value_usd',
        displayName: 'Appraised Value (USD)',
        dataType: 'DECIMAL',
        description: 'Latest appraised market value in USD.',
        isPrimaryKey: false,
        isTitle: false,
        synonyms: ['Appraised Valuation'],
        enumDescriptions: [],
        binding: { mode: 'column', tableFqn: colTbl.fullyQualifiedName, columnName: 'appraised_value_usd', sqlExpression: '' },
      },
    ],
  }
  const collateralLink: LinkTypeSpec = {
    id: 'lnk_secured_by_collateral',
    apiName: 'secured_by_collateral',
    displayName: 'Secured By Collateral',
    sourceObjectId: loanObj.id,
    targetObjectId: collateralObj.id,
    direction: 'directed',
    cardinality: '1:N',
    description: 'Links a Loan contract to its pledged Collateral assets.',
    binding: {
      mode: 'foreign_key',
      joinColumns: [{ sourceColumn: 'loan_id', targetColumn: 'loan_id' }],
      bridgeTableFqn: '',
      sourceKeyColumn: '',
      bridgeSourceColumn: '',
      bridgeTargetColumn: '',
      targetKeyColumn: '',
    },
  }
  const ltvMetric: MetricSpec = {
    id: 'met_total_collateral_value',
    apiName: 'total_collateral_value_usd',
    displayName: 'Total Collateral Value (USD)',
    description: 'Total appraised market value of pledged collaterals in USD.',
    unit: 'USD',
    granularity: 'collateral',
    sqlExpression: 'SUM(appraised_value_usd)',
    objectTypeId: collateralObj.id,
    sourceTableFqns: [colTbl.fullyQualifiedName],
    sourceColumnFqns: [`${colTbl.fullyQualifiedName}.appraised_value_usd`],
  }
  return { obj: collateralObj, link: collateralLink, metric: ltvMetric }
}

function getPendingItems(workspaceId: string): ProposalItem[] {
  return (state.proposals.get(workspaceId)?.items ?? []).filter((i) => i.status === 'pending')
}

function collectKnownObjects(
  ws: OntologyWorkspaceDetail,
  extraObjects: ObjectTypeSpec[] = [],
): ObjectTypeSpec[] {
  const byId = new Map<string, ObjectTypeSpec>()
  for (const o of ws.draft.objects) byId.set(o.id, o)
  for (const item of getPendingItems(ws.id)) {
    if (item.entityType === 'object' && item.changeType === 'add' && item.after) {
      const obj = item.after as unknown as ObjectTypeSpec
      if (obj.id && !byId.has(obj.id)) byId.set(obj.id, obj)
    }
  }
  for (const o of extraObjects) byId.set(o.id, o)
  return Array.from(byId.values())
}

function collectExistingLinkIndex(ws: OntologyWorkspaceDetail, extraLinks: LinkTypeSpec[] = []): {
  ids: Set<string>
  sigs: Set<string>
  bridgeFqns: Set<string>
} {
  const ids = new Set<string>()
  const sigs = new Set<string>()
  const bridgeFqns = new Set<string>()
  const register = (lnk: LinkTypeSpec) => {
    ids.add(lnk.id)
    sigs.add(linkSignatureKey(lnk))
    if (lnk.binding?.mode === 'bridge_table' && lnk.binding.bridgeTableFqn) {
      bridgeFqns.add(lnk.binding.bridgeTableFqn)
    }
  }
  for (const l of ws.draft.links) register(l)
  for (const item of getPendingItems(ws.id)) {
    if (item.entityType === 'link' && item.changeType === 'add' && item.after) {
      register(item.after as unknown as LinkTypeSpec)
    }
  }
  for (const l of extraLinks) register(l)
  return { ids, sigs, bridgeFqns }
}

/**
 * Infers all missing FK Links and M:N Bridge Table Links across existing + newly proposed objects.
 */
function inferPhysicalLinksForObjects(
  ws: OntologyWorkspaceDetail,
  allObjects: ObjectTypeSpec[],
  candidateBridgeFqns: string[],
  existingLinksExtra: LinkTypeSpec[] = [],
): ProposalItem[] {
  const objByTableFqn = new Map<string, ObjectTypeSpec>()
  for (const o of allObjects) {
    if (o.binding?.primaryTableFqn && !objByTableFqn.has(o.binding.primaryTableFqn)) {
      objByTableFqn.set(o.binding.primaryTableFqn, o)
    }
  }

  const linkIndex = collectExistingLinkIndex(ws, existingLinksExtra)
  const items: ProposalItem[] = []

  const addLinkProposal = (link: LinkTypeSpec, rationale: string) => {
    const sig = linkSignatureKey(link)
    if (linkIndex.ids.has(link.id) || linkIndex.sigs.has(sig)) return
    if (link.binding?.mode === 'bridge_table' && linkIndex.bridgeFqns.has(link.binding.bridgeTableFqn)) {
      return
    }
    linkIndex.ids.add(link.id)
    linkIndex.sigs.add(sig)
    if (link.binding?.mode === 'bridge_table' && link.binding.bridgeTableFqn) {
      linkIndex.bridgeFqns.add(link.binding.bridgeTableFqn)
    }
    const srcName = allObjects.find((o) => o.id === link.sourceObjectId)?.displayName ?? link.sourceObjectId
    const dstName = allObjects.find((o) => o.id === link.targetObjectId)?.displayName ?? link.targetObjectId
    items.push({
      id: nextId('prop_item'),
      entityType: 'link',
      changeType: 'add',
      targetId: link.id,
      parentObjectId: null,
      title: `Add Link "${srcName} → ${dstName}" (${link.displayName})`,
      rationale,
      before: null,
      after: link as unknown as Record<string, unknown>,
      status: 'pending',
    })
  }

  // 1) Direct Foreign Key Links across ALL modeled object tables (both intra-batch and cross-draft)
  for (const [tableFqn, childObj] of objByTableFqn.entries()) {
    const tbl = catalogTableByFqn.get(tableFqn)
    if (!tbl) continue
    for (const c of tbl.columns) {
      if (!c.isForeignKey || !c.foreignKeyTarget) continue
      const lastDot = c.foreignKeyTarget.lastIndexOf('.')
      if (lastDot <= 0) continue
      const parentTableFqn = c.foreignKeyTarget.slice(0, lastDot)
      const parentCol = c.foreignKeyTarget.slice(lastDot + 1)
      const parentObj = objByTableFqn.get(parentTableFqn)
      if (!parentObj) continue

      const tpl = SEMANTIC_FK_TEMPLATES.find(
        (t) =>
          tableFqn.endsWith(t.childTableSuffix) &&
          c.name.toLowerCase() === t.fkColumn.toLowerCase() &&
          parentTableFqn.endsWith(t.parentTableSuffix),
      )

      let link: LinkTypeSpec
      if (tpl) {
        const srcObj = tpl.flipToParentSource ? parentObj : childObj
        const dstObj = tpl.flipToParentSource ? childObj : parentObj
        const srcCol = tpl.flipToParentSource ? parentCol : c.name
        const dstCol = tpl.flipToParentSource ? c.name : parentCol
        link = {
          id: tpl.id,
          apiName: tpl.apiName,
          displayName: tpl.displayName,
          sourceObjectId: srcObj.id,
          targetObjectId: dstObj.id,
          direction: 'directed',
          cardinality: tpl.cardinality,
          description: tpl.description,
          binding: {
            mode: 'foreign_key',
            joinColumns: [{ sourceColumn: srcCol, targetColumn: dstCol }],
            bridgeTableFqn: '',
            sourceKeyColumn: '',
            bridgeSourceColumn: '',
            bridgeTargetColumn: '',
            targetKeyColumn: '',
          },
        }
      } else {
        link = {
          id: `lnk_${parentObj.apiName}_has_${childObj.apiName}`,
          apiName: `${parentObj.apiName}_has_${childObj.apiName}`,
          displayName: `Has ${childObj.displayName}`,
          sourceObjectId: parentObj.id,
          targetObjectId: childObj.id,
          direction: 'directed',
          cardinality: '1:N',
          description: `Foreign key relationship via ${tbl.name}.${c.name} -> ${parentObj.apiName}.${parentCol}.`,
          binding: {
            mode: 'foreign_key',
            joinColumns: [{ sourceColumn: parentCol, targetColumn: c.name }],
            bridgeTableFqn: '',
            sourceKeyColumn: '',
            bridgeSourceColumn: '',
            bridgeTargetColumn: '',
            targetKeyColumn: '',
          },
        }
      }

      addLinkProposal(
        link,
        `Inferred from OpenMetadata FK constraint ${tbl.name}.${c.name} → ${parentTableFqn.split('.').pop()}.${parentCol}.`,
      )
    }
  }

  // 2) M:N Bridge Table Links (selected bridge tables + catalog bridge tables whose endpoints are modeled)
  const bridgeFqnPool = new Set<string>(candidateBridgeFqns)
  for (const tbl of mockCatalogTables) {
    if (isBridgeCatalogTable(tbl)) {
      bridgeFqnPool.add(tbl.fullyQualifiedName)
    }
  }

  for (const bridgeFqn of bridgeFqnPool) {
    const bridgeTbl = catalogTableByFqn.get(bridgeFqn)
    if (!bridgeTbl || !isBridgeCatalogTable(bridgeTbl)) continue
    const fkCols = bridgeTbl.columns.filter((c) => c.isForeignKey && c.foreignKeyTarget)
    if (fkCols.length < 2) continue

    const parseFk = (c: CatalogColumnDetail) => {
      const target = c.foreignKeyTarget!
      const lastDot = target.lastIndexOf('.')
      if (lastDot <= 0) return null
      return {
        bridgeCol: c.name,
        targetTableFqn: target.slice(0, lastDot),
        targetCol: target.slice(lastDot + 1),
      }
    }

    const fkA = parseFk(fkCols[0])
    const fkB = parseFk(fkCols[1])
    if (!fkA || !fkB) continue

    const objA = objByTableFqn.get(fkA.targetTableFqn)
    const objB = objByTableFqn.get(fkB.targetTableFqn)
    if (!objA || !objB) continue

    const tpl = SEMANTIC_BRIDGE_TEMPLATES.find((t) => bridgeFqn.endsWith(t.bridgeTableSuffix))
    const flip = Boolean(tpl?.flipEndpoints)
    const srcObj = flip ? objB : objA
    const dstObj = flip ? objA : objB
    const srcFk = flip ? fkB : fkA
    const dstFk = flip ? fkA : fkB

    const link: LinkTypeSpec = {
      id: tpl?.id ?? `lnk_bridge_${bridgeTbl.name.replace(/^link_/i, '')}`,
      apiName: tpl?.apiName ?? bridgeTbl.name.replace(/^link_/i, '').toLowerCase(),
      displayName: tpl?.displayName ?? titleCase(bridgeTbl.name),
      sourceObjectId: srcObj.id,
      targetObjectId: dstObj.id,
      direction: 'directed',
      cardinality: 'M:N',
      description:
        tpl?.description ??
        (bridgeTbl.description || `M:N bridge link resolved through ${bridgeTbl.schemaName}.${bridgeTbl.name}.`),
      binding: {
        mode: 'bridge_table',
        joinColumns: [],
        bridgeTableFqn: bridgeTbl.fullyQualifiedName,
        sourceKeyColumn: srcFk.targetCol,
        bridgeSourceColumn: srcFk.bridgeCol,
        bridgeTargetColumn: dstFk.bridgeCol,
        targetKeyColumn: dstFk.targetCol,
      },
    }

    addLinkProposal(
      link,
      `Inferred M:N bridge relationship via ${bridgeTbl.schemaName}.${bridgeTbl.name} (${srcFk.bridgeCol} ↔ ${dstFk.bridgeCol}).`,
    )
  }

  return items
}

/**
 * Synthesizes schema-verified analytical / derived / multi-hop Links when all base FKs are already modeled.
 */
function inferDerivedAnalyticalLinks(ws: OntologyWorkspaceDetail, maxCount = 2): ProposalItem[] {
  const allObjects = collectKnownObjects(ws)
  const objByTableFqn = new Map<string, ObjectTypeSpec>()
  for (const o of allObjects) {
    if (o.binding?.primaryTableFqn && !objByTableFqn.has(o.binding.primaryTableFqn)) {
      objByTableFqn.set(o.binding.primaryTableFqn, o)
    }
  }
  const linkIndex = collectExistingLinkIndex(ws)
  const items: ProposalItem[] = []

  const tryPush = (link: LinkTypeSpec, rationale: string): boolean => {
    if (items.length >= maxCount) return false
    const sig = linkSignatureKey(link)
    if (linkIndex.ids.has(link.id) || linkIndex.sigs.has(sig)) return false
    linkIndex.ids.add(link.id)
    linkIndex.sigs.add(sig)
    const srcName = allObjects.find((o) => o.id === link.sourceObjectId)?.displayName ?? link.sourceObjectId
    const dstName = allObjects.find((o) => o.id === link.targetObjectId)?.displayName ?? link.targetObjectId
    items.push({
      id: nextId('prop_item'),
      entityType: 'link',
      changeType: 'add',
      targetId: link.id,
      parentObjectId: null,
      title: `Add Link "${srcName} → ${dstName}" (${link.displayName})`,
      rationale,
      before: null,
      after: link as unknown as Record<string, unknown>,
      status: 'pending',
    })
    return true
  }

  // AML analytical & implicit FK/bridge shortcuts (100% column-verified against mockCatalogTables)
  const amlCust = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer')
  const amlAcct = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account')
  const amlTxn = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction')
  const amlAlert = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert')
  const amlStr = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_str_report')
  const amlCp = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_counterparty')
  const amlWl = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity')
  const amlCase = objByTableFqn.get('bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_investigation_case')

  if (amlTxn && amlAcct) {
    tryPush(
      {
        id: 'lnk_receives_on_us_transfer',
        apiName: 'receives_on_us_transfer',
        displayName: 'Receives On-Us Transfer',
        sourceObjectId: amlTxn.id,
        targetObjectId: amlAcct.id,
        direction: 'directed',
        cardinality: '1:N',
        description: 'Links internal on-us Transactions to the receiving credit Account via to_account_id.',
        binding: {
          mode: 'foreign_key',
          joinColumns: [{ sourceColumn: 'to_account_id', targetColumn: 'account_id' }],
          bridgeTableFqn: '',
          sourceKeyColumn: '',
          bridgeSourceColumn: '',
          bridgeTargetColumn: '',
          targetKeyColumn: '',
        },
      },
      'Discovered implicit on-us transfer key `obj_transaction.to_account_id → obj_account.account_id` for circular fund-flow analysis.',
    )
  }

  if (amlCust && amlTxn && amlAcct?.binding?.primaryTableFqn) {
    tryPush(
      {
        id: 'lnk_customer_transactions',
        apiName: 'customer_transactions',
        displayName: 'Customer Transactions (2-Hop)',
        sourceObjectId: amlCust.id,
        targetObjectId: amlTxn.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Direct analytical shortcut linking Customer to Transactions via obj_account bridge.',
        binding: {
          mode: 'bridge_table',
          joinColumns: [],
          bridgeTableFqn: amlAcct.binding.primaryTableFqn,
          sourceKeyColumn: 'customer_id',
          bridgeSourceColumn: 'customer_id',
          bridgeTargetColumn: 'account_id',
          targetKeyColumn: 'from_account_id',
        },
      },
      'Synthesized 2-hop NL2SQL shortcut Customer → Transaction via `obj_account` to accelerate customer-level velocity queries.',
    )
  }

  if (amlCp && amlWl) {
    tryPush(
      {
        id: 'lnk_counterparty_watchlist_screen',
        apiName: 'counterparty_watchlist_screen',
        displayName: 'Screened Against Watchlist',
        sourceObjectId: amlCp.id,
        targetObjectId: amlWl.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Cross-references external Counterparty legal names against authoritative sanctions Watchlist entries.',
        binding: {
          mode: 'foreign_key',
          joinColumns: [{ sourceColumn: 'entity_name', targetColumn: 'entity_name' }],
          bridgeTableFqn: '',
          sourceKeyColumn: '',
          bridgeSourceColumn: '',
          bridgeTargetColumn: '',
          targetKeyColumn: '',
        },
      },
      'Matched shared normalized legal name column `entity_name` between Counterparty and Watchlist Entity for counterparty screening.',
    )
  }

  if (amlCust && amlStr && amlCase?.binding?.primaryTableFqn) {
    tryPush(
      {
        id: 'lnk_customer_str_filings',
        apiName: 'customer_str_filings',
        displayName: 'Filed STR Reports',
        sourceObjectId: amlCust.id,
        targetObjectId: amlStr.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Links Customer subjects directly to regulatory STR filings bridged through Investigation Case.',
        binding: {
          mode: 'bridge_table',
          joinColumns: [],
          bridgeTableFqn: amlCase.binding.primaryTableFqn,
          sourceKeyColumn: 'customer_id',
          bridgeSourceColumn: 'primary_customer_id',
          bridgeTargetColumn: 'case_id',
          targetKeyColumn: 'case_id',
        },
      },
      'Synthesized compliance shortcut Customer → STR Report via `obj_investigation_case` for repeat-filer detection.',
    )
  }

  if (amlAcct && amlAlert) {
    tryPush(
      {
        id: 'lnk_account_customer_alerts',
        apiName: 'account_customer_alerts',
        displayName: 'Customer-Level Alerts',
        sourceObjectId: amlAcct.id,
        targetObjectId: amlAlert.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Correlates Accounts with AML Alerts raised on their owning Customer via shared customer_id.',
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
      'Inferred shared entity key `customer_id` linking Account freeze workflows to open AML Alerts.',
    )
  }

  // Lending 2-hop analytical shortcuts (100% column-verified against mockCatalogTables)
  const lendLoan = objByTableFqn.get('prod_pg.core_bank.lending.loans')
  const lendCust = objByTableFqn.get('prod_pg.core_bank.crm.customers')
  const lendRepay = objByTableFqn.get('analytics_dw.risk_mart.mart.v_repayment_schedule')
  const lendCol = objByTableFqn.get('prod_pg.core_bank.lending.loan_collaterals')

  if (lendCust && lendRepay && lendLoan?.binding?.primaryTableFqn) {
    tryPush(
      {
        id: 'lnk_customer_repayments',
        apiName: 'customer_repayments',
        displayName: 'Borrower Repayments',
        sourceObjectId: lendCust.id,
        targetObjectId: lendRepay.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Links a Borrower Customer directly to their Repayment Schedule installments bridged through Loans.',
        binding: {
          mode: 'bridge_table',
          joinColumns: [],
          bridgeTableFqn: lendLoan.binding.primaryTableFqn,
          sourceKeyColumn: 'customer_id',
          bridgeSourceColumn: 'customer_id',
          bridgeTargetColumn: 'loan_id',
          targetKeyColumn: 'loan_id',
        },
      },
      'Synthesized 2-hop bridge link Customer → Repayment Schedule via `lending.loans` for borrower-level collection analytics.',
    )
  }

  if (lendCust && lendCol && lendLoan?.binding?.primaryTableFqn) {
    tryPush(
      {
        id: 'lnk_customer_collaterals',
        apiName: 'customer_collaterals',
        displayName: 'Pledged Collaterals',
        sourceObjectId: lendCust.id,
        targetObjectId: lendCol.id,
        direction: 'directed',
        cardinality: 'M:N',
        description: 'Links a Borrower Customer to all pledged Collateral assets across their Loans.',
        binding: {
          mode: 'bridge_table',
          joinColumns: [],
          bridgeTableFqn: lendLoan.binding.primaryTableFqn,
          sourceKeyColumn: 'customer_id',
          bridgeSourceColumn: 'customer_id',
          bridgeTargetColumn: 'loan_id',
          targetKeyColumn: 'loan_id',
        },
      },
      'Synthesized borrower-to-collateral coverage link via `lending.loans` bridge for customer exposure rollup.',
    )
  }

  // Generic shared-column discovery for any custom workspace objects
  if (items.length === 0 && allObjects.length >= 2) {
    for (let i = 0; i < allObjects.length && items.length < maxCount; i += 1) {
      for (let j = i + 1; j < allObjects.length && items.length < maxCount; j += 1) {
        const a = allObjects[i]
        const b = allObjects[j]
        const tblA = a.binding?.primaryTableFqn ? catalogTableByFqn.get(a.binding.primaryTableFqn) : undefined
        const tblB = b.binding?.primaryTableFqn ? catalogTableByFqn.get(b.binding.primaryTableFqn) : undefined
        if (!tblA || !tblB) continue
        const sharedKey = tblA.columns.find(
          (ca) =>
            (ca.name.endsWith('_id') || ca.name.endsWith('_code')) &&
            tblB.columns.some((cb) => cb.name.toLowerCase() === ca.name.toLowerCase()),
        )
        if (!sharedKey) continue
        tryPush(
          {
            id: `lnk_${a.apiName}_${b.apiName}_via_${sharedKey.name}`,
            apiName: `${a.apiName}_to_${b.apiName}`,
            displayName: `Related To ${b.displayName}`,
            sourceObjectId: a.id,
            targetObjectId: b.id,
            direction: 'directed',
            cardinality: '1:N',
            description: `Inferred relationship joining ${a.displayName} and ${b.displayName} on shared key ${sharedKey.name}.`,
            binding: {
              mode: 'foreign_key',
              joinColumns: [{ sourceColumn: sharedKey.name, targetColumn: sharedKey.name }],
              bridgeTableFqn: '',
              sourceKeyColumn: '',
              bridgeSourceColumn: '',
              bridgeTargetColumn: '',
              targetKeyColumn: '',
            },
          },
          `Detected shared join key \`${sharedKey.name}\` across ${tblA.name} and ${tblB.name}.`,
        )
      }
    }
  }

  return items
}

function synthesizeKpiAndFilterItems(
  ws: OntologyWorkspaceDetail,
  mode: 'kpi' | 'filter' | 'both',
  instruction?: string,
  extraObjects: ObjectTypeSpec[] = [],
): ProposalItem[] {
  const allObjects = collectKnownObjects(ws, extraObjects)
  if (allObjects.length === 0) return []

  const existingMetricApis = new Set([
    ...ws.draft.metrics.map((m) => m.apiName.toLowerCase()),
    ...getPendingItems(ws.id)
      .filter((i) => i.entityType === 'metric' && i.after)
      .map((i) => String(i.after?.apiName ?? '').toLowerCase()),
  ])
  const existingFilterApis = new Set([
    ...ws.draft.businessFilters.map((f) => f.apiName.toLowerCase()),
    ...getPendingItems(ws.id)
      .filter((i) => i.entityType === 'businessFilter' && i.after)
      .map((i) => String(i.after?.apiName ?? '').toLowerCase()),
  ])

  const items: ProposalItem[] = []

  if (mode === 'kpi' || mode === 'both') {
    let addedMetrics = 0
    for (const obj of allObjects) {
      if (addedMetrics >= (mode === 'kpi' ? 2 : 1)) break
      const primaryTable = obj.binding?.primaryTableFqn ?? ''
      for (const prop of obj.properties) {
        if (addedMetrics >= (mode === 'kpi' ? 2 : 1)) break
        if (
          prop.binding?.mode !== 'column' ||
          !prop.binding.columnName ||
          !['DECIMAL', 'DOUBLE', 'INT', 'INTEGER', 'NUMERIC', 'BIGINT'].includes(
            prop.dataType.toUpperCase(),
          )
        ) {
          continue
        }
        const isAvg = /score|rate|pct|days|cnt|count/i.test(prop.apiName)
        const fn = isAvg ? 'AVG' : 'SUM'
        const apiName = `${isAvg ? 'avg' : 'total'}_${obj.apiName}_${prop.apiName}`
        if (existingMetricApis.has(apiName.toLowerCase())) continue
        existingMetricApis.add(apiName.toLowerCase())

        const metric: MetricSpec = {
          id: nextId('met_ai'),
          apiName,
          displayName: `${isAvg ? 'Average' : 'Total'} ${obj.displayName} ${prop.displayName}`,
          description: instruction
            ? `Copilot KPI on ${obj.displayName}.${prop.displayName} (${instruction.slice(0, 60)}).`
            : `Standard ${fn} analytical metric over ${obj.displayName}.${prop.displayName}.`,
          unit: /usd|amount|balance|value|principal/i.test(prop.apiName)
            ? 'USD'
            : /days/i.test(prop.apiName)
              ? 'days'
              : /score/i.test(prop.apiName)
                ? 'score'
                : 'count',
          granularity: obj.apiName,
          sqlExpression: `${fn}(${prop.binding.columnName})`,
          objectTypeId: obj.id,
          sourceTableFqns: primaryTable ? [primaryTable] : [],
          sourceColumnFqns: primaryTable ? [`${primaryTable}.${prop.binding.columnName}`] : [],
        }
        items.push({
          id: nextId('prop_item'),
          entityType: 'metric',
          changeType: 'add',
          targetId: metric.id,
          parentObjectId: null,
          title: `Add Metric "${metric.displayName}"`,
          rationale: `Derived from numeric column ${prop.binding.columnName} on ${obj.displayName}.`,
          before: null,
          after: metric as unknown as Record<string, unknown>,
          status: 'pending',
        })
        addedMetrics += 1
      }
    }

    // Fallback count metric if all numeric columns already covered
    if (addedMetrics === 0) {
      const obj = allObjects[0]
      const pkProp = obj.properties.find((p) => p.isPrimaryKey) ?? obj.properties[0]
      const colName = pkProp?.binding?.columnName || 'id'
      const primaryTable = obj.binding?.primaryTableFqn ?? ''
      const apiName = `${obj.apiName}_volume_${Date.now().toString(36).slice(-3)}`
      const metric: MetricSpec = {
        id: nextId('met_ai'),
        apiName,
        displayName: `${obj.displayName} Active Volume`,
        description: `Distinct count of ${obj.displayName} records for executive dashboards.`,
        unit: 'count',
        granularity: obj.apiName,
        sqlExpression: `COUNT(DISTINCT ${colName})`,
        objectTypeId: obj.id,
        sourceTableFqns: primaryTable ? [primaryTable] : [],
        sourceColumnFqns: primaryTable && pkProp?.binding?.columnName ? [`${primaryTable}.${colName}`] : [],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'metric',
        changeType: 'add',
        targetId: metric.id,
        parentObjectId: null,
        title: `Add Metric "${metric.displayName}"`,
        rationale: `Distinct entity count metric backed by PK column ${colName}.`,
        before: null,
        after: metric as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }
  }

  if (mode === 'filter' || mode === 'both') {
    let addedFilters = 0
    for (const obj of allObjects) {
      if (addedFilters >= (mode === 'filter' ? 2 : 1)) break
      const primaryTable = obj.binding?.primaryTableFqn ?? ''
      for (const prop of obj.properties) {
        if (addedFilters >= (mode === 'filter' ? 2 : 1)) break
        if (prop.binding?.mode !== 'column' || !prop.binding.columnName || prop.enumDescriptions.length === 0) {
          continue
        }
        for (const enumItem of prop.enumDescriptions) {
          if (addedFilters >= (mode === 'filter' ? 2 : 1)) break
          const apiName = `${obj.apiName}_${prop.apiName}_${slugifyApiName(enumItem.value)}`
          if (existingFilterApis.has(apiName.toLowerCase())) continue
          existingFilterApis.add(apiName.toLowerCase())

          const isBool = prop.dataType.toUpperCase() === 'BOOLEAN'
          const whereSql = isBool
            ? `${prop.binding.columnName} = ${enumItem.value.toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE'}`
            : `${prop.binding.columnName} = '${enumItem.value}'`
          const flt: BusinessFilterSpec = {
            id: nextId('flt_ai'),
            apiName,
            displayName: `${obj.displayName} · ${enumItem.value}`,
            objectTypeId: obj.id,
            description:
              enumItem.description ||
              `Reusable business filter isolating ${obj.displayName} where ${prop.displayName} = '${enumItem.value}'.`,
            whereSql,
            sourceTableFqns: primaryTable ? [primaryTable] : [],
            sourceColumnFqns: primaryTable ? [`${primaryTable}.${prop.binding.columnName}`] : [],
          }
          items.push({
            id: nextId('prop_item'),
            entityType: 'businessFilter',
            changeType: 'add',
            targetId: flt.id,
            parentObjectId: null,
            title: `Add Business Filter "${flt.displayName}"`,
            rationale: `Derived from PII-safe enum value '${enumItem.value}' on ${prop.binding.columnName}.`,
            before: null,
            after: flt as unknown as Record<string, unknown>,
            status: 'pending',
          })
          addedFilters += 1
        }
      }
    }
  }

  return items
}

function synthesizeSplitEntityProposals(
  ws: OntologyWorkspaceDetail,
  mode: 'filter' | 'subentity' | 'custom',
  customText: string,
): ProposalItem[] {
  const allObjects = collectKnownObjects(ws)
  const items: ProposalItem[] = []
  if (allObjects.length === 0) return items

  // Prefer Loan or Customer as the target entity to split
  const targetObj =
    allObjects.find((o) => /loan|customer/i.test(o.apiName)) ?? allObjects[0]
  const primaryTable = targetObj.binding?.primaryTableFqn ?? ''
  const enumProp =
    targetObj.properties.find(
      (p) =>
        p.binding?.mode === 'column' &&
        p.binding.columnName &&
        p.enumDescriptions.length >= 2 &&
        /type|segment|status|rating/i.test(p.apiName),
    ) ??
    targetObj.properties.find(
      (p) => p.binding?.mode === 'column' && p.binding.columnName && p.enumDescriptions.length > 0,
    )

  if (mode === 'subentity') {
    const val = enumProp?.enumDescriptions[0]?.value ?? 'ACTIVE'
    const colName = enumProp?.binding?.columnName ?? ''
    const isLending = targetObj.id === 'obj_loan'
    const subDisplayName = isLending
      ? 'Corporate & SME Loan'
      : enumProp
        ? `${titleCase(val)} ${targetObj.displayName}`
        : `Specialized ${targetObj.displayName}`
    const subApiName = slugifyApiName(subDisplayName, `${targetObj.apiName}_sub`)
    const subId = `obj_${subApiName}`
    const rowFilterSql = colName ? `${colName} = '${val}'` : ''

    const maxX = Math.max(...allObjects.map((o) => o.position?.x ?? 80), 80)
    const subObj: ObjectTypeSpec = {
      ...cloneData(targetObj),
      id: subId,
      apiName: subApiName,
      displayName: subDisplayName,
      description: `Row-filtered sub-entity specialized from ${targetObj.displayName}${rowFilterSql ? ` (${rowFilterSql})` : ''}.`,
      synonyms: [subDisplayName, `${targetObj.displayName} Subtype`],
      binding: targetObj.binding
        ? {
            ...cloneData(targetObj.binding),
            rowFilterSql,
          }
        : null,
      position: { x: Math.min(maxX + 320, 1280), y: (targetObj.position?.y ?? 90) + 120 },
      properties: targetObj.properties.map((p) => ({
        ...cloneData(p),
        id: `prop_${subApiName}_${p.apiName}`,
      })),
    }

    items.push({
      id: nextId('prop_item'),
      entityType: 'object',
      changeType: 'add',
      targetId: subObj.id,
      parentObjectId: null,
      title: `Add Sub-Entity "${subObj.displayName}"`,
      rationale: `Split from ${targetObj.displayName} with physical row filter${rowFilterSql ? ` \`WHERE ${rowFilterSql}\`` : ''}.`,
      before: null,
      after: subObj as unknown as Record<string, unknown>,
      status: 'pending',
    })

    // Connect the new Sub-Entity via an inherited FK Link to a related entity (or parent PK link!)
    const existingLink = ws.draft.links.find(
      (l) =>
        l.binding?.mode === 'foreign_key' &&
        (l.sourceObjectId === targetObj.id || l.targetObjectId === targetObj.id),
    )
    if (existingLink && existingLink.binding) {
      const isSource = existingLink.sourceObjectId === targetObj.id
      const peerId = isSource ? existingLink.targetObjectId : existingLink.sourceObjectId
      const peerObj = allObjects.find((o) => o.id === peerId)
      if (peerObj) {
        const subLink: LinkTypeSpec = {
          id: `lnk_${subApiName}_${existingLink.apiName}`,
          apiName: `${subApiName}_${existingLink.apiName}`,
          displayName: `${existingLink.displayName} (${subDisplayName})`,
          sourceObjectId: isSource ? subObj.id : peerObj.id,
          targetObjectId: isSource ? peerObj.id : subObj.id,
          direction: existingLink.direction,
          cardinality: existingLink.cardinality,
          description: `Inherited relationship linking ${subObj.displayName} and ${peerObj.displayName}.`,
          binding: cloneData(existingLink.binding),
        }
        items.push({
          id: nextId('prop_item'),
          entityType: 'link',
          changeType: 'add',
          targetId: subLink.id,
          parentObjectId: null,
          title: `Add Link "${isSource ? subObj.displayName : peerObj.displayName} → ${isSource ? peerObj.displayName : subObj.displayName}"`,
          rationale: `Automatically inherited FK join from ${targetObj.displayName} so ${subObj.displayName} stays connected on the ER graph.`,
          before: null,
          after: subLink as unknown as Record<string, unknown>,
          status: 'pending',
        })
      }
    } else {
      const pkCol = targetObj.properties.find((p) => p.isPrimaryKey)?.binding?.columnName
      if (pkCol) {
        const specLink: LinkTypeSpec = {
          id: `lnk_${subApiName}_specializes_${targetObj.apiName}`,
          apiName: `specializes_${targetObj.apiName}`,
          displayName: `Specializes ${targetObj.displayName}`,
          sourceObjectId: subObj.id,
          targetObjectId: targetObj.id,
          direction: 'directed',
          cardinality: '1:1',
          description: `Specialization link tying ${subObj.displayName} back to base ${targetObj.displayName}.`,
          binding: {
            mode: 'foreign_key',
            joinColumns: [{ sourceColumn: pkCol, targetColumn: pkCol }],
            bridgeTableFqn: '',
            sourceKeyColumn: '',
            bridgeSourceColumn: '',
            bridgeTargetColumn: '',
            targetKeyColumn: '',
          },
        }
        items.push({
          id: nextId('prop_item'),
          entityType: 'link',
          changeType: 'add',
          targetId: specLink.id,
          parentObjectId: null,
          title: `Add Link "${subObj.displayName} → ${targetObj.displayName}"`,
          rationale: `1:1 specialization link on primary key \`${pkCol}\`.`,
          before: null,
          after: specLink as unknown as Record<string, unknown>,
          status: 'pending',
        })
      }
    }

    // Add a companion KPI metric on the new sub-entity
    items.push(...synthesizeKpiAndFilterItems(ws, 'kpi', subDisplayName, [subObj]).slice(0, 1))
    return items
  }

  if (mode === 'custom') {
    const note = customText.trim() || 'Custom semantic rule'
    if (/link|join|relation|bridge/i.test(note)) {
      const links = [
        ...inferPhysicalLinksForObjects(ws, allObjects, ws.selectedTables),
        ...inferDerivedAnalyticalLinks(ws, 2),
      ].slice(0, 2)
      if (links.length > 0) return links
    }
    if (/metric|kpi|sum|avg|rate|ratio/i.test(note)) {
      return synthesizeKpiAndFilterItems(ws, 'kpi', note)
    }
    const colName = enumProp?.binding?.columnName ?? targetObj.properties[0]?.binding?.columnName ?? ''
    const sampleVal = enumProp?.enumDescriptions[0]?.value ?? 'ACTIVE'
    const customApi = `custom_${slugifyApiName(note, 'rule')}`
    const flt: BusinessFilterSpec = {
      id: nextId('flt_custom'),
      apiName: customApi,
      displayName: `${targetObj.displayName} · ${note.slice(0, 28)}`,
      objectTypeId: targetObj.id,
      description: `Custom business rule from Copilot feedback: "${note}".`,
      whereSql: colName ? `${colName} = '${sampleVal}'` : '1 = 1',
      sourceTableFqns: primaryTable ? [primaryTable] : [],
      sourceColumnFqns: primaryTable && colName ? [`${primaryTable}.${colName}`] : [],
    }
    items.push({
      id: nextId('prop_item'),
      entityType: 'businessFilter',
      changeType: 'add',
      targetId: flt.id,
      parentObjectId: null,
      title: `Add Custom Filter "${flt.displayName}"`,
      rationale: `Synthesized directly from your custom specification: "${note}".`,
      before: null,
      after: flt as unknown as Record<string, unknown>,
      status: 'pending',
    })
    return items
  }

  // mode === 'filter': emit complementary Business Filters + 1 KPI Metric
  const filters = synthesizeKpiAndFilterItems(ws, 'filter', 'Entity segmentation filters')
  const kpis = synthesizeKpiAndFilterItems(ws, 'kpi', 'Segmented entity KPI').slice(0, 1)
  return [...filters, ...kpis]
}

function buildProposalsForTables(
  ws: OntologyWorkspaceDetail,
  tableFqns: string[],
  source: 'initial_draft' | 'copilot_refinement' | 'cluster_draft',
  instruction?: string,
): OntologyProposalBatch {
  const boundPrimaryFqns = new Set(
    ws.draft.objects.map((o) => o.binding?.primaryTableFqn).filter(Boolean),
  )
  const items: ProposalItem[] = []
  const unmodeled = tableFqns.filter((fqn) => !boundPrimaryFqns.has(fqn) && catalogTableByFqn.has(fqn))

  const bridgeFqns = tableFqns.filter((fqn) => {
    const tbl = catalogTableByFqn.get(fqn)
    return Boolean(tbl && isBridgeCatalogTable(tbl))
  })

  // Prefer curated domain object tables over raw ODS staging & M:N bridge tables
  const objectCandidates = unmodeled.filter((fqn) => {
    const tbl = catalogTableByFqn.get(fqn)!
    return !fqn.includes('.ods_core_banking.') && !isBridgeCatalogTable(tbl)
  })
  const toModel = (
    objectCandidates.length > 0
      ? objectCandidates
      : unmodeled.filter((fqn) => !isBridgeCatalogTable(catalogTableByFqn.get(fqn)!))
  ).slice(0, 12)

  const proposedObjects: ObjectTypeSpec[] = []

  toModel.forEach((fqn, idx) => {
    const tbl = catalogTableByFqn.get(fqn)!
    const apiName = tbl.name.replace(/^obj_|^v_/i, '').toLowerCase()
    const objId = `obj_${apiName}`
    if (ws.draft.objects.some((o) => o.id === objId)) return

    const newObj = buildObjectFromCatalogTable(tbl, ws.draft.objects.length + idx)
    proposedObjects.push(newObj)

    items.push({
      id: nextId('prop_item'),
      entityType: 'object',
      changeType: 'add',
      targetId: newObj.id,
      parentObjectId: null,
      title: `Add Object Type "${newObj.displayName}"`,
      rationale: `Mapped from catalog table ${tbl.schemaName}.${tbl.name} with ${newObj.properties.length} bound properties.`,
      before: null,
      after: newObj as unknown as Record<string, unknown>,
      status: 'pending',
    })
  })

  // Infer ALL physical FK links (including intra-batch!) AND M:N bridge table links
  const allObjectsAfterProposal = collectKnownObjects(ws, proposedObjects)
  const inferredLinks = inferPhysicalLinksForObjects(ws, allObjectsAfterProposal, bridgeFqns)
  items.push(...inferredLinks)

  // If drafting a fresh workspace (0 existing metrics/filters), also include a starter Metric & Filter
  if (proposedObjects.length > 0 && ws.draft.metrics.length === 0 && ws.draft.businessFilters.length === 0) {
    items.push(...synthesizeKpiAndFilterItems(ws, 'both', instruction, proposedObjects))
  }

  // If all selected tables are already modeled, synthesize rich semantic enrichments (including Links!)
  if (items.length === 0) {
    const hasLoan = ws.draft.objects.some((o) => o.id === 'obj_loan')
    const hasCollateral = ws.draft.objects.some((o) => o.id === 'obj_collateral')
    if (hasLoan && !hasCollateral) {
      const bundle = buildCollateralBundle(ws)
      if (bundle) {
        items.push(
          {
            id: nextId('prop_item'),
            entityType: 'object',
            changeType: 'add',
            targetId: bundle.obj.id,
            parentObjectId: null,
            title: 'Add Object Type "Loan Collateral"',
            rationale: 'Discovered related table lending.loan_collaterals via FK to lending.loans.',
            before: null,
            after: bundle.obj as unknown as Record<string, unknown>,
            status: 'pending',
          },
          {
            id: nextId('prop_item'),
            entityType: 'link',
            changeType: 'add',
            targetId: bundle.link.id,
            parentObjectId: null,
            title: 'Add Link "Loan → Loan Collateral" (Secured By Collateral)',
            rationale: 'Direct 1:N FK join on loan_id.',
            before: null,
            after: bundle.link as unknown as Record<string, unknown>,
            status: 'pending',
          },
          {
            id: nextId('prop_item'),
            entityType: 'metric',
            changeType: 'add',
            targetId: bundle.metric.id,
            parentObjectId: null,
            title: 'Add Metric "Total Collateral Value (USD)"',
            rationale: 'Enables LTV & collateral coverage analytics in NL2SQL.',
            before: null,
            after: bundle.metric as unknown as Record<string, unknown>,
            status: 'pending',
          },
        )
      }
    } else if (ws.draft.objects.length > 0) {
      // Propose at least 1 schema-verified Link (if available) + 1 Metric + 1 Business Filter
      const derivedLinks = inferDerivedAnalyticalLinks(ws, 1)
      items.push(...derivedLinks)
      items.push(...synthesizeKpiAndFilterItems(ws, 'both', instruction))
    }
  }

  return ontologyProposalBatchSchema.parse({
    id: nextId('batch'),
    workspaceId: ws.id,
    source,
    summary:
      items.length > 0
        ? `Proposed ${items.length} modeling change(s) verified against OpenMetadata schemas`
        : 'No additional schema changes needed',
    createdAt: new Date().toISOString(),
    items,
  })
}

interface MockEkbDocument {
  docId: string
  title: string
  domain: 'aml' | 'lending' | 'general'
  category: string
  summary: string
  keywords: string[]
}

const MOCK_EKB_DOCUMENTS: MockEkbDocument[] = [
  {
    docId: 'EKB-AML-2026-04',
    title: 'FinCEN Structuring & Near-CTR Monitoring Standard',
    domain: 'aml',
    category: 'Compliance Policy',
    summary:
      'Transactions in the USD 8,000–9,999.99 band (`amount_usd >= 8000 AND amount_usd < 10000`) are classified as near-CTR structuring candidates requiring aggregate volume monitoring.',
    keywords: ['aml', 'structuring', 'ctr', 'fincen', 'smurfing', 'transaction', 'threshold', 'money laundering'],
  },
  {
    docId: 'EKB-KYC-2026-11',
    title: 'Enhanced Due Diligence (EDD) & High-Risk Customer Governance',
    domain: 'aml',
    category: 'KYC Standard',
    summary:
      'Customers with composite ML `risk_score >= 75` and `kyc_status = \'EDD_REQUIRED\'` require priority EDD review and quarterly board reporting.',
    keywords: ['kyc', 'cdd', 'edd', 'pep', 'risk', 'customer', 'ubo', 'aml', 'compliance'],
  },
  {
    docId: 'EKB-FIU-2026-08',
    title: 'FIU Critical Alert Escalation & 24-Hour SLA Playbook',
    domain: 'aml',
    category: 'Operations Playbook',
    summary:
      'Open AML alerts with `alert_score >= 90` enter the Tier-1 critical escalation queue with a mandatory 24-hour investigator triage SLA.',
    keywords: ['alert', 'fiu', 'sar', 'str', 'escalation', 'sla', 'triage', 'aml', 'case'],
  },
  {
    docId: 'EKB-RISK-2026-02',
    title: 'Basel III Delinquency Buckets & Non-Performing Loan (NPL) Policy',
    domain: 'lending',
    category: 'Credit Risk Policy',
    summary:
      'Loans 90+ days past due (`loan_status = \'DELINQUENT\' AND overdue_days >= 90`) are classified as Stage-3 NPL exposures; 30–89 DPD loans are Stage-2 early-warning exposures.',
    keywords: ['loan', 'lending', 'delinquent', 'npl', 'basel', 'dpd', 'overdue', 'credit', 'risk', 'stage'],
  },
  {
    docId: 'EKB-COLL-2026-09',
    title: 'Collateral Valuation & Loan-to-Value (LTV) Haircut Standard',
    domain: 'lending',
    category: 'Risk Standard',
    summary:
      'Pledged collateral records (`lending.loan_collaterals`) link 1:N to loan contracts on `loan_id` to compute portfolio LTV and collateral coverage ratios.',
    keywords: ['collateral', 'ltv', 'valuation', 'loan', 'lending', 'pledged', 'secured'],
  },
  {
    docId: 'EKB-LEND-2026-05',
    title: 'Retail & SME Underwriting Data Dictionary',
    domain: 'lending',
    category: 'Business Glossary',
    summary:
      'Canonical enterprise definitions for borrower segments (`RETAIL`, `SME`, `PRIVATE`), principal disbursement exposure, and repayment schedule tracking.',
    keywords: ['underwriting', 'borrower', 'segment', 'sme', 'retail', 'repayment', 'principal', 'loan'],
  },
  {
    docId: 'EKB-GOV-2026-01',
    title: 'Enterprise Semantic Layer & Ontology Modeling Standard',
    domain: 'general',
    category: 'Data Governance',
    summary:
      'Enforces `snake_case` API names, verified physical column lineage on all Metrics and Business Filters, and PII-safe enum filter predicates.',
    keywords: ['ontology', 'semantic', 'governance', 'metric', 'filter', 'kpi', 'standard', 'policy'],
  },
  {
    docId: 'EKB-DATA-2026-03',
    title: 'Cross-Domain Master Entity & Physical Lineage Policy',
    domain: 'general',
    category: 'Architecture Standard',
    summary:
      'Every semantic Object Type and Link Type must map to certified OpenMetadata warehouse tables with explicit join keys and auditable lineage.',
    keywords: ['lineage', 'entity', 'link', 'master', 'metadata', 'schema', 'table', 'binding'],
  },
]

function searchMockEkb(ws: OntologyWorkspaceDetail, query: string): MockEkbDocument[] {
  const haystack = `${ws.id} ${ws.name} ${ws.description} ${ws.primaryDomainFqn ?? ''} ${query}`.toLowerCase()
  const isAml = /aml|fincen|kyc|str|sanction|watchlist/.test(haystack)
  const isLending = /lending|loan|borrower|collateral|repayment|credit/.test(haystack)
  const preferredDomain: MockEkbDocument['domain'] = isAml ? 'aml' : isLending ? 'lending' : 'general'

  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2 && t !== 'ekb')

  const scored = MOCK_EKB_DOCUMENTS.map((doc) => {
    let score = doc.domain === preferredDomain ? 10 : doc.domain === 'general' ? 3 : 0
    for (const tok of tokens) {
      if (doc.keywords.some((kw) => kw.includes(tok) || tok.includes(kw))) score += 4
      if (doc.title.toLowerCase().includes(tok)) score += 3
      if (doc.summary.toLowerCase().includes(tok)) score += 2
    }
    return { doc, score }
  })

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, 3).map((entry) => entry.doc)
}

function synthesizeEkbGroundedProposals(
  ws: OntologyWorkspaceDetail,
  query: string,
  docs: MockEkbDocument[],
): ProposalItem[] {
  const existingMetricApis = new Set([
    ...ws.draft.metrics.map((m) => m.apiName.toLowerCase()),
    ...getPendingItems(ws.id)
      .filter((i) => i.entityType === 'metric' && i.after)
      .map((i) => String(i.after?.apiName ?? '').toLowerCase()),
  ])
  const existingFilterApis = new Set([
    ...ws.draft.businessFilters.map((f) => f.apiName.toLowerCase()),
    ...getPendingItems(ws.id)
      .filter((i) => i.entityType === 'businessFilter' && i.after)
      .map((i) => String(i.after?.apiName ?? '').toLowerCase()),
  ])

  const items: ProposalItem[] = []
  const hasAmlTxn = ws.draft.objects.some((o) => o.id === 'obj_transaction')
  const hasAmlCustomer = ws.draft.objects.some((o) => o.id === 'obj_customer')
  const hasAmlAlert = ws.draft.objects.some((o) => o.id === 'obj_aml_alert')
  const hasLoan = ws.draft.objects.some((o) => o.id === 'obj_loan')

  if (hasAmlTxn || hasAmlCustomer || hasAmlAlert) {
    if (hasAmlTxn && !existingFilterApis.has('ekb_near_ctr_structuring_txn')) {
      const flt: BusinessFilterSpec = {
        id: nextId('flt_ekb'),
        apiName: 'ekb_near_ctr_structuring_txn',
        displayName: 'Near-CTR Structuring Band ($8k-$10k)',
        objectTypeId: 'obj_transaction',
        description:
          'Transactions between USD 8,000 and USD 9,999.99 flagged as near-CTR structuring candidates per EKB-AML-2026-04.',
        whereSql: 'obj_transaction.amount_usd >= 8000 AND obj_transaction.amount_usd < 10000',
        sourceTableFqns: ['bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction'],
        sourceColumnFqns: [
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.amount_usd',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'businessFilter',
        changeType: 'add',
        targetId: flt.id,
        parentObjectId: null,
        title: `Add Business Filter "${flt.displayName}"`,
        rationale:
          '[EKB-AML-2026-04] Grounded in FinCEN Structuring & Near-CTR Monitoring Standard and verified on obj_transaction.amount_usd.',
        before: null,
        after: flt as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }

    if (hasAmlTxn && !existingMetricApis.has('ekb_near_ctr_structuring_volume_usd')) {
      const met: MetricSpec = {
        id: nextId('met_ekb'),
        apiName: 'ekb_near_ctr_structuring_volume_usd',
        displayName: 'Near-CTR Structuring Volume (USD)',
        description:
          'Total USD transaction volume falling in the $8,000–$9,999.99 structuring monitoring band (EKB-AML-2026-04).',
        unit: 'USD',
        granularity: 'transaction',
        sqlExpression:
          'SUM(CASE WHEN obj_transaction.amount_usd >= 8000 AND obj_transaction.amount_usd < 10000 THEN obj_transaction.amount_usd ELSE 0 END)',
        objectTypeId: 'obj_transaction',
        sourceTableFqns: ['bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction'],
        sourceColumnFqns: [
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction.amount_usd',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'metric',
        changeType: 'add',
        targetId: met.id,
        parentObjectId: null,
        title: `Add Metric "${met.displayName}"`,
        rationale:
          '[EKB-AML-2026-04] Quantifies near-threshold structuring volume aligned with Enterprise Knowledge Base policy.',
        before: null,
        after: met as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }

    if (hasAmlCustomer && !existingFilterApis.has('ekb_edd_priority_customer')) {
      const flt: BusinessFilterSpec = {
        id: nextId('flt_ekb'),
        apiName: 'ekb_edd_priority_customer',
        displayName: 'EDD Priority High-Risk Customers',
        objectTypeId: 'obj_customer',
        description:
          'Customers with composite risk score >= 75 and pending EDD_REQUIRED status per EKB-KYC-2026-11.',
        whereSql: "obj_customer.risk_score >= 75 AND obj_customer.kyc_status = 'EDD_REQUIRED'",
        sourceTableFqns: ['bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer'],
        sourceColumnFqns: [
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.risk_score',
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer.kyc_status',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'businessFilter',
        changeType: 'add',
        targetId: flt.id,
        parentObjectId: null,
        title: `Add Business Filter "${flt.displayName}"`,
        rationale:
          '[EKB-KYC-2026-11] Grounded in Enhanced Due Diligence Governance policy and bound to obj_customer.',
        before: null,
        after: flt as unknown as Record<string, unknown>,
        status: 'pending',
      })
    } else if (hasAmlAlert && !existingFilterApis.has('ekb_critical_escalation_alert')) {
      const flt: BusinessFilterSpec = {
        id: nextId('flt_ekb'),
        apiName: 'ekb_critical_escalation_alert',
        displayName: 'Tier-1 Critical Escalation Alerts (Score >= 90)',
        objectTypeId: 'obj_aml_alert',
        description:
          'Open AML alerts with composite alert_score >= 90 subject to 24-hour FIU escalation SLA per EKB-FIU-2026-08.',
        whereSql: "obj_aml_alert.status = 'OPEN' AND obj_aml_alert.alert_score >= 90",
        sourceTableFqns: ['bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert'],
        sourceColumnFqns: [
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.status',
          'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert.alert_score',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'businessFilter',
        changeType: 'add',
        targetId: flt.id,
        parentObjectId: null,
        title: `Add Business Filter "${flt.displayName}"`,
        rationale:
          '[EKB-FIU-2026-08] Enforces Tier-1 24h SLA escalation rule retrieved from EKB.',
        before: null,
        after: flt as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }
  } else if (hasLoan) {
    if (!existingFilterApis.has('ekb_npl_90d_loans')) {
      const flt: BusinessFilterSpec = {
        id: nextId('flt_ekb'),
        apiName: 'ekb_npl_90d_loans',
        displayName: 'Non-Performing Loans (90+ DPD · Stage 3)',
        objectTypeId: 'obj_loan',
        description:
          'Stage-3 Non-Performing Loans with DELINQUENT status and >= 90 overdue days per EKB-RISK-2026-02.',
        whereSql: "loan_status = 'DELINQUENT' AND overdue_days >= 90",
        sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
        sourceColumnFqns: [
          'prod_pg.core_bank.lending.loans.loan_status',
          'prod_pg.core_bank.lending.loans.overdue_days',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'businessFilter',
        changeType: 'add',
        targetId: flt.id,
        parentObjectId: null,
        title: `Add Business Filter "${flt.displayName}"`,
        rationale:
          '[EKB-RISK-2026-02] Derived from Basel III Delinquency Buckets & NPL Policy in EKB.',
        before: null,
        after: flt as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }

    if (!existingMetricApis.has('ekb_npl_exposure_usd')) {
      const met: MetricSpec = {
        id: nextId('met_ekb'),
        apiName: 'ekb_npl_exposure_usd',
        displayName: 'NPL Principal Exposure (90+ DPD)',
        description:
          'Total USD loan principal classified as Stage-3 Non-Performing (overdue_days >= 90) per EKB-RISK-2026-02.',
        unit: 'USD',
        granularity: 'loan',
        sqlExpression: 'SUM(CASE WHEN overdue_days >= 90 THEN principal_amount ELSE 0 END)',
        objectTypeId: 'obj_loan',
        sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
        sourceColumnFqns: [
          'prod_pg.core_bank.lending.loans.overdue_days',
          'prod_pg.core_bank.lending.loans.principal_amount',
        ],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'metric',
        changeType: 'add',
        targetId: met.id,
        parentObjectId: null,
        title: `Add Metric "${met.displayName}"`,
        rationale:
          '[EKB-RISK-2026-02] Quantifies Basel III Stage-3 NPL exposure using verified lending.loans columns.',
        before: null,
        after: met as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }

    if (!existingFilterApis.has('ekb_stage2_early_warning_loans')) {
      const flt: BusinessFilterSpec = {
        id: nextId('flt_ekb'),
        apiName: 'ekb_stage2_early_warning_loans',
        displayName: 'Stage-2 Early Warning Loans (30–89 DPD)',
        objectTypeId: 'obj_loan',
        description:
          'Loans in the 30 to 89 days past due Stage-2 early-warning bucket per EKB-RISK-2026-02.',
        whereSql: 'overdue_days >= 30 AND overdue_days < 90',
        sourceTableFqns: ['prod_pg.core_bank.lending.loans'],
        sourceColumnFqns: ['prod_pg.core_bank.lending.loans.overdue_days'],
      }
      items.push({
        id: nextId('prop_item'),
        entityType: 'businessFilter',
        changeType: 'add',
        targetId: flt.id,
        parentObjectId: null,
        title: `Add Business Filter "${flt.displayName}"`,
        rationale:
          '[EKB-RISK-2026-02] Captures Basel III Stage-2 early-warning delinquency segment from EKB.',
        before: null,
        after: flt as unknown as Record<string, unknown>,
        status: 'pending',
      })
    }
  }

  if (items.length === 0) {
    const primaryDoc = docs[0]
    const fallback = synthesizeKpiAndFilterItems(ws, 'both', `EKB ${primaryDoc?.docId ?? ''}: ${query}`)
    return fallback.map((item) => ({
      ...item,
      rationale: primaryDoc ? `[${primaryDoc.docId}] ${item.rationale}` : item.rationale,
    }))
  }

  return items.slice(0, 3)
}

function buildModelAuditSummary(ws: OntologyWorkspaceDetail): {
  summaryText: string
  question: MultipleChoiceQuestion
} {
  const allObjects = collectKnownObjects(ws)
  const linkedObjIds = new Set<string>()
  for (const l of ws.draft.links) {
    linkedObjIds.add(l.sourceObjectId)
    linkedObjIds.add(l.targetObjectId)
  }
  const isolatedObjects = ws.draft.objects.filter((o) => !linkedObjIds.has(o.id))
  const missingPhysicalLinks = inferPhysicalLinksForObjects(ws, allObjects, ws.selectedTables)
  const derivedLinks = inferDerivedAnalyticalLinks(ws, 2)
  const hasUnmodeledCollateral =
    ws.draft.objects.some((o) => o.id === 'obj_loan') &&
    !ws.draft.objects.some((o) => o.id === 'obj_collateral')

  const lines = [
    `Completed ontology coverage audit for **${ws.name}**:`,
    `• Current scale: ${ws.draft.objects.length} Object Types · ${ws.draft.links.length} Link Types · ${ws.draft.metrics.length} Metrics · ${ws.draft.businessFilters.length} Business Filters`,
    missingPhysicalLinks.length > 0
      ? `• Found ${missingPhysicalLinks.length} unmodeled physical foreign key / M:N bridge table relationship(s) ready to add as Link Types`
      : derivedLinks.length > 0
        ? `• All base foreign keys are modeled; found ${derivedLinks.length} additional derived Link(s) (2-hop bridge / implicit FK) to accelerate multi-hop NL2SQL analytics`
        : `• Relationship graph is complete with no unmodeled physical foreign keys`,
    isolatedObjects.length > 0
      ? `• Isolated object notice: ${isolatedObjects.map((o) => o.displayName).join(', ')} currently have no connected links`
      : `• All objects are connected with no isolated nodes`,
    hasUnmodeledCollateral
      ? `• Catalog discovery: \`lending.loan_collaterals\` has a foreign key to \`lending.loans\`; you can add a Loan Collateral object and Secured By Collateral link`
      : `• Ready to add core numeric KPI metrics and PII-safe enum Business Filters`,
    '',
    'Select the modeling enhancements to generate in this batch (multi-select supported):',
  ]

  const options: MultipleChoiceQuestion['options'] = []
  if (missingPhysicalLinks.length > 0 || derivedLinks.length > 0) {
    options.push({
      id: 'opt_discover_links',
      label:
        missingPhysicalLinks.length > 0
          ? `Add ${missingPhysicalLinks.length} missing FK / M:N Bridge Link(s)`
          : `Add ${derivedLinks.length} multi-hop / implicit FK Link(s)`,
      description: 'Automatically bind OpenMetadata foreign keys or bridge tables and preview them as dashed green Ghost Links on the canvas',
      recommended: true,
      isCustom: false,
    })
  }
  if (hasUnmodeledCollateral) {
    options.push({
      id: 'opt_add_collateral',
      label: 'Add Loan Collateral object + Secured By Collateral link',
      description: 'Bind prod_pg.core_bank.lending.loan_collaterals and create the 1:N foreign key link automatically',
      recommended: true,
      isCustom: false,
    })
  }
  options.push(
    {
      id: 'opt_add_kpi',
      label: 'Add core aggregate KPI metrics (SUM / AVG)',
      description: 'Scan numeric columns to generate standard aggregate metrics with column lineage',
      recommended: options.length === 0,
      isCustom: false,
    },
    {
      id: 'opt_add_filter',
      label: 'Add reusable Business Filters',
      description: 'Generate standardized WHERE filters from PII-safe low-cardinality enum values',
      recommended: false,
      isCustom: false,
    },
  )

  return {
    summaryText: lines.join('\n'),
    question: ensureCustomOption({
      id: nextId('q_audit'),
      prompt: 'Select the ontology enhancement proposals to generate (multi-select):',
      multiSelect: true,
      category: 'rule',
      answered: false,
      selectedOptionIds: [],
      customText: '',
      options,
    }),
  }
}

function mergeProposalBatches(
  existing: OntologyProposalBatch | undefined,
  incoming: OntologyProposalBatch,
): OntologyProposalBatch {
  if (!existing) return incoming
  const pendingExisting = existing.items.filter((i) => i.status === 'pending')
  const incomingKeys = new Set(incoming.items.map((i) => `${i.entityType}:${i.targetId}`))
  const preserved = pendingExisting.filter((i) => !incomingKeys.has(`${i.entityType}:${i.targetId}`))
  return {
    ...incoming,
    items: [...preserved, ...incoming.items],
  }
}

function clusterSelectedTables(fqns: string[]): TableCluster[] {
  const groups = new Map<string, string[]>()
  for (const fqn of fqns) {
    const tbl = catalogTableByFqn.get(fqn)
    const parts = fqn.split('.')
    const label = tbl
      ? `${tbl.domainName || tbl.schemaName} (${tbl.schemaName})`
      : `${parts[parts.length - 2] || 'default'}`
    const list = groups.get(label) ?? []
    list.push(fqn)
    groups.set(label, list)
  }
  let idx = 0
  return Array.from(groups.entries()).map(([name, list]) => ({
    id: `cluster_${++idx}`,
    name,
    description: `${list.length} table(s): ${list.slice(0, 4).map((f) => f.split('.').pop()).join(', ')}${list.length > 4 ? '…' : ''}`,
    tableFqns: list,
    drafted: false,
  }))
}

// ================= NL2SQL Sandbox Engine =================

function computeMockSandboxTrace(
  ws: OntologyWorkspaceDetail,
  input: SandboxQueryInput,
): SandboxTrace {
  let activeModel: OntologyDraft
  let retrievalSource: string

  if (input.mode === 'published') {
    const verList = state.versions.get(ws.id) ?? []
    const requestedVer = input.versionId
      ? verList.find((v) => v.id === input.versionId)
      : undefined
    const syncedVer =
      requestedVer ??
      verList.find((v) => v.id === ws.activeVersionId && v.syncStatus === 'SYNCED') ??
      verList.find((v) => v.syncStatus === 'SYNCED')
    if (!syncedVer) {
      throw new ApiError(
        `No SYNCED OpenMetadata release exists for "${ws.name}". Publish a version and click "Sync to OpenMetadata" first, or switch to Studio Draft mode.`,
        400,
      )
    }
    activeModel = syncedVer.snapshot
    const glossaryFqn = syncedVer.syncDetails?.glossaryFqn ?? `StewardOntology_${ws.id}`
    retrievalSource = `OpenMetadata Published Glossary (${glossaryFqn} · v${syncedVer.versionNumber})`
  } else {
    activeModel = ws.draft
    retrievalSource = `Studio Draft (${ws.name})`
  }

  const sessions = state.sandboxSessions.get(ws.id) ?? []
  const targetSession = input.sessionId
    ? sessions.find((s) => s.id === input.sessionId)
    : undefined

  return buildRichMockSandboxTrace({
    ws,
    activeModel,
    retrievalSource,
    input,
    catalogTableByFqn,
    previousTracesInSession: targetSession?.traces ?? [],
    nextId,
  })
}

function persistMockSandboxTrace(ws: OntologyWorkspaceDetail, trace: SandboxTrace): void {
  const hist = state.sandboxHistory.get(ws.id) ?? []
  state.sandboxHistory.set(ws.id, [trace, ...hist].slice(0, 40))

  const sessions = state.sandboxSessions.get(ws.id) ?? []
  if (trace.sessionId) {
    const target = sessions.find((s) => s.id === trace.sessionId)
    if (target) {
      if (target.traces.length === 0 && /^New Session\b/i.test(target.title)) {
        target.title =
          trace.question.length > 48
            ? `${trace.question.slice(0, 48).trim()}…`
            : trace.question
      }
      target.traces.push(trace)
      target.mode = trace.mode
      target.updatedAt = trace.createdAt
      const wf = trace.workflow
      if (wf) {
        const autoTags = new Set<string>(target.tags.filter((t) => t !== 'Interactive'))
        if (wf.loopIterations.length > 1) autoTags.add('Self-Correction Loop')
        if (wf.securityGuardrail.verdict === 'blocked') autoTags.add('Guardrail Block')
        else if (wf.securityGuardrail.verdict === 'masked') autoTags.add('PII Masked')
        if (target.traces.length > 1) autoTags.add('Multi-Turn')
        if (autoTags.size === 0) autoTags.add('7-Stage Verified')
        target.tags = Array.from(autoTags).slice(0, 3)
      }
      state.sandboxSessions.set(ws.id, sessions)
      return
    }
  }

  const fallbackSession: SandboxSession = {
    id: trace.sessionId ?? nextId('sess'),
    workspaceId: ws.id,
    title:
      trace.question.length > 48
        ? `${trace.question.slice(0, 48).trim()}…`
        : trace.question,
    mode: trace.mode,
    versionId: null,
    versionLabel: trace.mode === 'published' ? 'Published' : 'Draft',
    description: 'Interactive NL2SQL workflow evaluation session.',
    tags: [trace.mode === 'published' ? 'OM Published' : 'Studio Draft'],
    createdAt: trace.createdAt,
    updatedAt: trace.createdAt,
    traces: [trace],
  }
  state.sandboxSessions.set(ws.id, [fallbackSession, ...sessions])
}

function runMockSandbox(ws: OntologyWorkspaceDetail, input: SandboxQueryInput): SandboxTrace {
  const trace = computeMockSandboxTrace(ws, input)
  persistMockSandboxTrace(ws, trace)
  return trace
}

// ================= Exported Mock Studio API =================

export const mockStudioApi = {
  async getHealth(): Promise<HealthCheckResponse> {
    await delay(40)
    return healthCheckResponseSchema.parse({
      status: 'ok',
      service: 'steward-console-mock',
      version: '0.2.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
      database: {
        connected: true,
        dialect: 'sqlite',
        latencyMs: 0.8,
        schemaVersion: 1,
      },
    })
  },

  async getOpenMetadataConfig(): Promise<OpenMetadataConfigResponse> {
    await delay(60)
    return openMetadataConfigResponseSchema.parse(cloneData(state.omConfig))
  },

  async saveOpenMetadataConfig(
    input: SaveOpenMetadataConfigInput,
  ): Promise<OpenMetadataConfigResponse> {
    await delay(120)
    const baseUrl = input.baseUrl?.trim()
    if (!baseUrl) {
      throw new ApiError('OpenMetadata server URL is required', 400)
    }
    const now = new Date().toISOString()
    const hasNewToken = Boolean(input.botToken?.trim())
    state.omConfig = {
      ...state.omConfig,
      configured: true,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      hasToken: hasNewToken ? true : state.omConfig.hasToken,
      maskedToken: hasNewToken ? maskSecret(input.botToken!) : state.omConfig.maskedToken,
      updatedAt: now,
    }
    return openMetadataConfigResponseSchema.parse(cloneData(state.omConfig))
  },

  async testOpenMetadataConnection(
    override?: SaveOpenMetadataConfigInput,
  ): Promise<OpenMetadataTestResult> {
    await delay(280)
    const targetUrl = override?.baseUrl?.trim() || state.omConfig.baseUrl
    if (!targetUrl) {
      throw new ApiError('OpenMetadata server URL is required', 400)
    }
    const now = new Date().toISOString()
    const result: OpenMetadataTestResult = {
      ok: true,
      serverVersion: '1.6.4',
      readAccess: true,
      writeAccess: true,
      message: `Connected to ${targetUrl} (OpenMetadata v1.6.4 Demo) · Read & Custom Property bootstrap verified.`,
      checkedAt: now,
      customProperties: [
        { entityType: 'glossary', propertyName: 'ontologyVersion', propertyType: 'string', status: 'existing' },
        { entityType: 'glossary', propertyName: 'workspaceId', propertyType: 'string', status: 'existing' },
        { entityType: 'glossaryTerm', propertyName: 'bindingSpecJson', propertyType: 'string', status: 'existing' },
        { entityType: 'glossaryTerm', propertyName: 'joinSpecJson', propertyType: 'string', status: 'existing' },
        { entityType: 'metric', propertyName: 'bindingSpecJson', propertyType: 'string', status: 'existing' },
        { entityType: 'table', propertyName: 'ontologyManagedBy', propertyType: 'string', status: 'created', message: 'Bootstrapped in demo catalog' },
      ],
    }
    state.omConfig = {
      ...state.omConfig,
      configured: true,
      lastTestedAt: now,
      lastTestResult: result,
      updatedAt: now,
    }
    return openMetadataTestResultSchema.parse(cloneData(result))
  },

  async getCatalogTree(): Promise<CatalogTreeResponse> {
    await delay(80)
    if (!state.omConfig.configured) {
      throw new ApiError('OpenMetadata connection is not configured.', 400)
    }
    return catalogTreeResponseSchema.parse({
      domains: cloneData(mockCatalogDomains),
      services: cloneData(mockCatalogServices),
    })
  },

  async listCatalogTables(params: CatalogTableSearchParams = {}): Promise<CatalogTablesResponse> {
    await delay(90)
    if (!state.omConfig.configured) {
      throw new ApiError('OpenMetadata connection is not configured.', 400)
    }

    let list = [...mockCatalogTables]
    if (params.domain) {
      const domLower = params.domain.toLowerCase()
      list = list.filter(
        (t) =>
          t.domainFqn?.toLowerCase() === domLower ||
          t.domainFqn?.toLowerCase().startsWith(`${domLower}.`) ||
          t.domainName?.toLowerCase() === domLower,
      )
    }
    if (params.service) {
      list = list.filter((t) => t.serviceName.toLowerCase() === params.service!.toLowerCase())
    }
    if (params.database) {
      const dbLower = params.database.toLowerCase()
      list = list.filter(
        (t) =>
          `${t.serviceName}.${t.databaseName}`.toLowerCase() === dbLower ||
          t.databaseName.toLowerCase() === dbLower,
      )
    }
    if (params.schema) {
      const schLower = params.schema.toLowerCase()
      list = list.filter(
        (t) =>
          `${t.serviceName}.${t.databaseName}.${t.schemaName}`.toLowerCase() === schLower ||
          t.schemaName.toLowerCase() === schLower,
      )
    }
    if (params.q) {
      const q = params.q.toLowerCase()
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.fullyQualifiedName.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.tagFQN.toLowerCase().includes(q)),
      )
    }

    const limit = Math.max(1, params.limit ?? 50)
    const startIdx = params.after ? Number.parseInt(params.after, 10) || 0 : 0
    const page = list.slice(startIdx, startIdx + limit)
    const nextAfter = startIdx + limit < list.length ? String(startIdx + limit) : null

    return catalogTablesResponseSchema.parse({
      items: page.map((t) => ({
        id: t.id,
        name: t.name,
        fullyQualifiedName: t.fullyQualifiedName,
        tableType: t.tableType,
        domainFqn: t.domainFqn,
        domainName: t.domainName,
        serviceName: t.serviceName,
        databaseName: t.databaseName,
        schemaName: t.schemaName,
        description: t.description,
        columnCount: t.columnCount,
        tags: cloneData(t.tags),
        updatedAt: t.updatedAt,
      })),
      total: list.length,
      paging: {
        after: nextAfter,
        before: startIdx > 0 ? String(Math.max(0, startIdx - limit)) : null,
        limit,
      },
    })
  },

  async getCatalogTableDetail(fqn: string): Promise<CatalogTableDetail> {
    await delay(70)
    const found = catalogTableByFqn.get(fqn)
    if (!found) {
      throw new ApiError(`Table "${fqn}" was not found in mock OpenMetadata catalog.`, 404)
    }
    return catalogTableDetailSchema.parse(cloneData(found))
  },

  async listWorkspaces(): Promise<OntologyWorkspaceSummary[]> {
    await delay(60)
    const list = Array.from(state.workspaces.values())
      .map(toSummary)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return list
  },

  async createWorkspace(input: CreateWorkspaceInput): Promise<OntologyWorkspaceDetail> {
    await delay(120)
    const parsed = createWorkspaceInputSchema.parse(input)
    const now = new Date().toISOString()
    const id = nextId('ws')
    const detail: OntologyWorkspaceDetail = {
      id,
      name: parsed.name.trim(),
      description: parsed.description ?? '',
      primaryDomainFqn: parsed.primaryDomainFqn ?? null,
      selectedTables: [],
      selectedTablesCount: 0,
      skills: [],
      skillsCount: 0,
      enabledSkillsCount: 0,
      objectCount: 0,
      linkCount: 0,
      metricCount: 0,
      filterCount: 0,
      activeVersionId: null,
      activeVersionNumber: null,
      pendingProposalCount: 0,
      draft: createEmptyDraft(),
      createdAt: now,
      updatedAt: now,
    }
    state.workspaces.set(id, detail)
    state.versions.set(id, [])
    state.copilotSessions.set(id, { workspaceId: id, messages: [], clusters: [], updatedAt: now })
    state.sandboxHistory.set(id, [])
    return ontologyWorkspaceDetailSchema.parse(cloneData(detail))
  },

  async getWorkspace(workspaceId: string): Promise<OntologyWorkspaceDetail> {
    await delay(50)
    const ws = syncWorkspaceCounts(requireWorkspace(workspaceId))
    return ontologyWorkspaceDetailSchema.parse(cloneData(ws))
  },

  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<OntologyWorkspaceDetail> {
    await delay(90)
    const ws = requireWorkspace(workspaceId)
    const now = new Date().toISOString()
    if (input.name !== undefined) ws.name = input.name.trim() || ws.name
    if (input.description !== undefined) ws.description = input.description
    if (input.primaryDomainFqn !== undefined) ws.primaryDomainFqn = input.primaryDomainFqn
    if (input.selectedTables !== undefined) {
      ws.selectedTables = Array.from(new Set(input.selectedTables.map((t) => t.trim()).filter(Boolean)))
    }
    if (input.skills !== undefined) {
      ws.skills = cloneData(input.skills).map((s) =>
        workspaceSkillSchema.parse({ ...s, updatedAt: s.updatedAt || now }),
      )
    }
    ws.updatedAt = now
    syncWorkspaceCounts(ws)
    return ontologyWorkspaceDetailSchema.parse(cloneData(ws))
  },

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await delay(90)
    requireWorkspace(workspaceId)
    state.workspaces.delete(workspaceId)
    state.proposals.delete(workspaceId)
    state.copilotSessions.delete(workspaceId)
    state.versions.delete(workspaceId)
    state.sandboxHistory.delete(workspaceId)
  },

  async saveWorkspaceSkills(
    workspaceId: string,
    skills: WorkspaceSkill[],
  ): Promise<OntologyWorkspaceDetail> {
    await delay(100)
    const ws = requireWorkspace(workspaceId)
    const now = new Date().toISOString()
    const seen = new Set<string>()
    ws.skills = cloneData(skills).map((raw) => {
      const parsed = workspaceSkillSchema.parse(raw)
      if (seen.has(parsed.id)) throw new ApiError(`Duplicate Skill ID "${parsed.id}".`, 400)
      seen.add(parsed.id)
      return {
        ...parsed,
        name: parsed.name.trim(),
        description: parsed.description.trim(),
        content: parsed.content.trim(),
        sourceFilename: parsed.sourceFilename?.trim() || null,
        updatedAt: parsed.updatedAt || now,
      }
    })
    ws.updatedAt = now
    syncWorkspaceCounts(ws)
    return ontologyWorkspaceDetailSchema.parse(cloneData(ws))
  },

  async saveDraft(workspaceId: string, rawDraft: OntologyDraft): Promise<OntologyWorkspaceDetail> {
    await delay(70)
    const ws = requireWorkspace(workspaceId)
    const draft = ontologyDraftSchema.parse(cloneData(rawDraft))
    assertDraftReferentialIntegrity(draft)
    ws.draft = draft
    ws.updatedAt = new Date().toISOString()
    syncWorkspaceCounts(ws)
    return ontologyWorkspaceDetailSchema.parse(cloneData(ws))
  },

  async deleteObjectType(
    workspaceId: string,
    objectId: string,
    cascade = false,
  ): Promise<OntologyWorkspaceDetail> {
    await delay(80)
    const ws = requireWorkspace(workspaceId)
    const targetObj = ws.draft.objects.find((o) => o.id === objectId)
    if (!targetObj) {
      throw new ApiError(`Object Type "${objectId}" was not found in workspace "${workspaceId}".`, 404)
    }
    const refLinks = ws.draft.links.filter(
      (l) => l.sourceObjectId === objectId || l.targetObjectId === objectId,
    )
    const refFilters = ws.draft.businessFilters.filter((f) => f.objectTypeId === objectId)
    if ((refLinks.length > 0 || refFilters.length > 0) && !cascade) {
      const parts: string[] = []
      if (refLinks.length > 0) parts.push(`Links: ${refLinks.map((l) => l.displayName).join(', ')}`)
      if (refFilters.length > 0) {
        parts.push(`Business Filters: ${refFilters.map((f) => f.displayName).join(', ')}`)
      }
      throw new ApiError(
        `Cannot delete Object Type "${targetObj.displayName}" because it is referenced by ${parts.join(' and ')}. Pass cascade=true to remove dependent items.`,
        409,
      )
    }

    ws.draft = {
      objects: ws.draft.objects.filter((o) => o.id !== objectId),
      links: ws.draft.links.filter((l) => l.sourceObjectId !== objectId && l.targetObjectId !== objectId),
      businessFilters: ws.draft.businessFilters.filter((f) => f.objectTypeId !== objectId),
      metrics: ws.draft.metrics.map((m) => (m.objectTypeId === objectId ? { ...m, objectTypeId: null } : m)),
    }
    ws.updatedAt = new Date().toISOString()
    syncWorkspaceCounts(ws)
    return ontologyWorkspaceDetailSchema.parse(cloneData(ws))
  },

  async getWorkspaceDrift(workspaceId: string): Promise<SchemaDriftReport> {
    await delay(80)
    const ws = requireWorkspace(workspaceId)
    return computeWorkspaceDrift(ws)
  },

  async getDataAgentConfig(): Promise<DataAgentConfigResponse> {
    await delay(60)
    return dataAgentConfigResponseSchema.parse(cloneData(state.daConfig))
  },

  async saveDataAgentConfig(input: SaveDataAgentConfigInput): Promise<DataAgentConfigResponse> {
    await delay(100)
    const baseUrl = input.baseUrl?.trim()
    if (!baseUrl) {
      throw new ApiError('DataAgent service URL is required', 400)
    }
    const hasNewToken = Boolean(input.authToken?.trim())
    state.daConfig = {
      ...state.daConfig,
      configured: true,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      hasAuthToken: hasNewToken ? true : state.daConfig.hasAuthToken,
      maskedAuthToken: hasNewToken ? maskSecret(input.authToken!) : state.daConfig.maskedAuthToken,
      timeoutMs: input.timeoutMs ?? state.daConfig.timeoutMs,
      source: 'settings',
    }
    return dataAgentConfigResponseSchema.parse(cloneData(state.daConfig))
  },

  async testDataAgentConnection(override?: SaveDataAgentConfigInput): Promise<DataAgentTestResult> {
    await delay(220)
    const targetUrl = override?.baseUrl?.trim() || state.daConfig.baseUrl
    const now = new Date().toISOString()
    const result: DataAgentTestResult = {
      ok: true,
      ready: true,
      model: 'gemini-2.5-pro',
      plugins: ['nl2sql', 'steward-console'],
      pluginInstalled: true,
      instanceId: 'da-demo-studio-01',
      latencyMs: 38,
      message: `Connected to DataAgent at ${targetUrl} (Demo Mock Runtime · steward-console plugin ready).`,
      checkedAt: now,
    }
    state.daConfig = {
      ...state.daConfig,
      lastTestedAt: now,
      lastTestOk: true,
      lastTestMessage: result.message,
      lastAgentInfo: {
        ready: true,
        model: result.model,
        plugins: result.plugins,
        pluginInstalled: true,
        instanceId: result.instanceId,
        entry: 'steward-console',
        timeoutSeconds: Math.round(state.daConfig.timeoutMs / 1000),
      },
    }
    return dataAgentTestResultSchema.parse(result)
  },

  async getPendingProposal(workspaceId: string): Promise<OntologyProposalBatch | null> {
    await delay(50)
    requireWorkspace(workspaceId)
    const batch = state.proposals.get(workspaceId)
    if (!batch || !batch.items.some((i) => i.status === 'pending')) return null
    return ontologyProposalBatchSchema.parse(cloneData(batch))
  },

  async generateInitialDraft(
    workspaceId: string,
    body: { tableFqns?: string[]; instruction?: string } = {},
  ): Promise<OntologyProposalBatch> {
    await delay(350)
    const ws = requireWorkspace(workspaceId)
    const targetTables = body.tableFqns?.length ? body.tableFqns : ws.selectedTables
    const incoming = buildProposalsForTables(ws, targetTables, 'initial_draft', body.instruction)
    const merged = mergeProposalBatches(state.proposals.get(workspaceId), incoming)
    state.proposals.set(workspaceId, merged)
    syncWorkspaceCounts(ws)
    return ontologyProposalBatchSchema.parse(cloneData(merged))
  },

  async editProposalItem(
    workspaceId: string,
    itemId: string,
    after: Record<string, unknown>,
  ): Promise<OntologyProposalBatch> {
    await delay(70)
    requireWorkspace(workspaceId)
    const batch = state.proposals.get(workspaceId)
    if (!batch) throw new ApiError('No pending proposal batch found.', 404)
    const item = batch.items.find((i) => i.id === itemId)
    if (!item) throw new ApiError(`Proposal item "${itemId}" not found.`, 404)
    item.after = cloneData(after)
    return ontologyProposalBatchSchema.parse(cloneData(batch))
  },

  async resolveProposalItem(
    workspaceId: string,
    itemId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    await delay(90)
    const ws = requireWorkspace(workspaceId)
    const batch = state.proposals.get(workspaceId)
    if (!batch) throw new ApiError('No pending proposal batch found.', 404)

    const { draft: nextDraft, batch: nextBatch } = resolveProposalBatch(ws.draft, batch, {
      scope: 'single',
      itemId,
      action,
    })
    ws.draft = nextDraft
    ws.updatedAt = new Date().toISOString()

    const hasPending = nextBatch.items.some((i) => i.status === 'pending')
    if (hasPending) state.proposals.set(workspaceId, nextBatch)
    else state.proposals.delete(workspaceId)

    syncWorkspaceCounts(ws)
    return {
      workspace: ontologyWorkspaceDetailSchema.parse(cloneData(ws)),
      proposal: hasPending ? ontologyProposalBatchSchema.parse(cloneData(nextBatch)) : null,
    }
  },

  async resolveAllProposals(
    workspaceId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    await delay(120)
    const ws = requireWorkspace(workspaceId)
    const batch = state.proposals.get(workspaceId)
    if (!batch) throw new ApiError('No pending proposal batch found.', 404)

    const { draft: nextDraft } = resolveProposalBatch(ws.draft, batch, {
      scope: 'all',
      action,
    })
    ws.draft = nextDraft
    ws.updatedAt = new Date().toISOString()
    state.proposals.delete(workspaceId)
    syncWorkspaceCounts(ws)

    return {
      workspace: ontologyWorkspaceDetailSchema.parse(cloneData(ws)),
      proposal: null,
    }
  },

  async getCopilotSession(workspaceId: string): Promise<CopilotSession> {
    await delay(50)
    requireWorkspace(workspaceId)
    const existing = state.copilotSessions.get(workspaceId)
    if (existing) return copilotSessionSchema.parse(cloneData(existing))
    const fresh: CopilotSession = {
      workspaceId,
      messages: [],
      clusters: [],
      updatedAt: new Date().toISOString(),
    }
    state.copilotSessions.set(workspaceId, fresh)
    return copilotSessionSchema.parse(cloneData(fresh))
  },

  async runCopilotTurn(
    workspaceId: string,
    input: CopilotTurnInput,
  ): Promise<CopilotTurnResponse> {
    const res = await mockStudioApi.streamCopilotTurn(workspaceId, input, () => {})
    if (!res) throw new ApiError('Copilot turn cancelled.', 499)
    return res
  },

  async streamCopilotTurn(
    workspaceId: string,
    input: CopilotTurnInput,
    onEvent: (event: CopilotStreamEvent) => void,
    externalSignal?: AbortSignal,
  ): Promise<CopilotTurnResponse | null> {
    const ws = requireWorkspace(workspaceId)
    const session =
      state.copilotSessions.get(workspaceId) ??
      (() => {
        const s: CopilotSession = {
          workspaceId,
          messages: [],
          clusters: [],
          updatedAt: new Date().toISOString(),
        }
        state.copilotSessions.set(workspaceId, s)
        return s
      })()

    const ctrl = new AbortController()
    state.activeStreams.set(workspaceId, ctrl)
    const onExternalAbort = () => ctrl.abort()
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      const now = new Date().toISOString()

      // Case 1: >25 tables -> automatic thematic clustering
      if (input.triggerInitialDraft && ws.selectedTables.length > 25) {
        await delay(200, ctrl.signal)
        const clusters = clusterSelectedTables(ws.selectedTables)
        session.clusters = clusters
        const clusterQuestion: MultipleChoiceQuestion = ensureCustomOption({
          id: nextId('q_cluster'),
          prompt: `Selected ${ws.selectedTables.length} tables (exceeds the single-turn limit of 25). Grouped into ${clusters.length} business themes. Choose which theme to draft first:`,
          multiSelect: false,
          category: 'cluster_selection',
          answered: false,
          selectedOptionIds: [],
          customText: '',
          options: clusters.map((c, idx) => ({
            id: c.id,
            label: `${c.name} (${c.tableFqns.length} tables)`,
            description: c.description,
            recommended: idx === 0,
            isCustom: false,
          })),
        })
        session.messages.push({
          id: nextId('msg'),
          role: 'assistant',
          content: `Detected ${ws.selectedTables.length} catalog tables. Clustered into ${clusters.length} thematic groups — pick a cluster below to draft incrementally.`,
          createdAt: now,
          questions: [clusterQuestion],
          proposalBatchId: null,
          toolEvents: [],
        })
        session.updatedAt = now
        const response: CopilotTurnResponse = copilotTurnResponseSchema.parse({
          session: cloneData(session),
          proposal: state.proposals.get(workspaceId) ?? null,
          clustered: true,
        })
        onEvent({ type: 'turn_completed', response })
        return response
      }

      // Mark answered questions & capture user summaries
      const answerLines: string[] = []
      let answeredCluster: TableCluster | null = null
      if (input.answers?.length) {
        for (const ans of input.answers) {
          for (const msg of session.messages) {
            const q = msg.questions.find((item) => item.id === ans.questionId)
            if (!q) continue
            q.answered = true
            q.selectedOptionIds = ans.selectedOptionIds
            q.customText = ans.customText ?? ''
            const chosenLabels = ans.selectedOptionIds.map((optId) => {
              if (optId === CUSTOM_OPTION_ID) {
                return `${CUSTOM_OPTION_LABEL} (${ans.customText || 'not provided'})`
              }
              return q.options.find((o) => o.id === optId)?.label ?? optId
            })
            answerLines.push(`Q: ${q.prompt} -> A: ${chosenLabels.join(', ')}`)
          }
          const foundCluster = session.clusters.find((c) => ans.selectedOptionIds.includes(c.id))
          if (foundCluster) answeredCluster = foundCluster
        }
      }

      const ekbRequested = hasEkbReference({ message: input.message, sources: input.sources })

      const userText = [
        answerLines.join('\n'),
        input.message?.trim() ?? '',
        input.triggerInitialDraft && !input.message?.trim() && answerLines.length === 0
          ? `Generate initial ontology draft for ${ws.selectedTables.length} selected table(s).`
          : '',
      ]
        .filter(Boolean)
        .join('\n')

      if (userText) {
        session.messages.push({
          id: nextId('msg'),
          role: 'user',
          content: userText,
          createdAt: now,
          questions: [],
          proposalBatchId: null,
          toolEvents: [],
          ...(ekbRequested ? { sources: ['ekb' as const] } : {}),
        })
      }

      // Emit realistic live streaming events
      const runId = nextId('run')
      onEvent({ type: 'run_started', threadId: `steward-ws-${ws.id}`, runId })
      await delay(140, ctrl.signal)

      const toolEvents: CopilotToolEvent[] = []
      let ekbDocs: MockEkbDocument[] = []

      if (ekbRequested) {
        const ekbToolId = nextId('tc_ekb')
        onEvent({ type: 'tool_start', id: ekbToolId, name: 'ekb_search' })
        await delay(140, ctrl.signal)
        onEvent({
          type: 'tool_progress',
          id: ekbToolId,
          name: 'ekb_search',
          summary: 'Connecting to Enterprise Knowledge Base (EKB) & running semantic search…',
        })
        await delay(180, ctrl.signal)

        ekbDocs = searchMockEkb(ws, userText)
        const docIds = ekbDocs.map((d) => d.docId).join(', ')
        const ekbSummary = `Retrieved ${ekbDocs.length} EKB document(s): ${docIds}`
        onEvent({
          type: 'tool_result',
          id: ekbToolId,
          name: 'ekb_search',
          status: 'completed',
          summary: ekbSummary,
        })
        toolEvents.push({
          id: ekbToolId,
          kind: 'tool',
          name: 'ekb_search',
          status: 'completed',
          summary: `${ekbSummary} (${ekbDocs.map((d) => d.title).join('; ')})`,
        })
      }

      const subId = nextId('sub')
      onEvent({ type: 'subagent_start', id: subId, name: 'om-catalog-explorer' })
      await delay(180, ctrl.signal)
      onEvent({
        type: 'subagent_finish',
        id: subId,
        name: 'om-catalog-explorer',
        status: 'completed',
        summary: ekbRequested
          ? `Cross-referenced ${ekbDocs.length} EKB document(s) against ${ws.selectedTables.length} table(s) & ${ws.draft.objects.length} Draft object(s)`
          : `Inspected ${ws.selectedTables.length} selected table(s) & ${ws.draft.objects.length} Draft object(s)`,
      })

      onEvent({
        type: 'reasoning_delta',
        delta: ekbRequested
          ? `Grounding modeling proposals in retrieved EKB documents (${ekbDocs.map((d) => d.docId).join(', ')}) and verifying physical column bindings against OpenMetadata…`
          : `Checking active Workspace Draft (${ws.draft.objects.length} objects, ${ws.draft.links.length} links) and ${ws.enabledSkillsCount} enabled modeling skill(s)…`,
      })
      await delay(160, ctrl.signal)

      toolEvents.push({
        id: subId,
        kind: 'subagent',
        name: 'om-catalog-explorer',
        status: 'completed',
        summary: ekbRequested
          ? `Verified EKB rules against ${ws.selectedTables.length} catalog table(s) & live Draft`
          : `Inspected ${ws.selectedTables.length} catalog table(s) & live Draft`,
      })

      let activeProposal: OntologyProposalBatch | null = state.proposals.get(workspaceId) ?? null
      let emittedProposalId: string | null = null
      const questions: MultipleChoiceQuestion[] = []
      let replyText = ''

      const emitBatch = async (
        items: ProposalItem[],
        source: 'initial_draft' | 'copilot_refinement' | 'cluster_draft',
        progressSummary: string,
      ): Promise<OntologyProposalBatch> => {
        const propToolId = nextId('tc')
        onEvent({ type: 'tool_start', id: propToolId, name: 'emit_modeling_proposal' })
        await delay(140, ctrl.signal)
        onEvent({
          type: 'tool_progress',
          id: propToolId,
          name: 'emit_modeling_proposal',
          summary: progressSummary,
        })
        await delay(160, ctrl.signal)

        const incoming = ontologyProposalBatchSchema.parse({
          id: nextId('batch'),
          workspaceId: ws.id,
          source,
          summary:
            items.length > 0
              ? `Proposed ${items.length} modeling change(s) verified against OpenMetadata schemas`
              : 'No additional schema changes needed',
          createdAt: new Date().toISOString(),
          items,
        })

        if (incoming.items.length > 0) {
          activeProposal = mergeProposalBatches(state.proposals.get(workspaceId), incoming)
          state.proposals.set(workspaceId, activeProposal)
          emittedProposalId = activeProposal.id
          syncWorkspaceCounts(ws)
        }

        const linkCnt = incoming.items.filter((i) => i.entityType === 'link').length
        const objCnt = incoming.items.filter((i) => i.entityType === 'object').length
        const summaryParts = [
          objCnt > 0 ? `${objCnt} object(s)` : '',
          linkCnt > 0 ? `${linkCnt} link(s)` : '',
          incoming.items.length - objCnt - linkCnt > 0
            ? `${incoming.items.length - objCnt - linkCnt} metric/filter(s)`
            : '',
        ].filter(Boolean)

        onEvent({
          type: 'tool_result',
          id: propToolId,
          name: 'emit_modeling_proposal',
          status: 'completed',
          summary: `Emitted ${incoming.items.length} item(s)${summaryParts.length ? `: ${summaryParts.join(', ')}` : ''}`,
        })
        toolEvents.push({
          id: propToolId,
          kind: 'tool',
          name: 'emit_modeling_proposal',
          status: 'completed',
          summary: `Emitted ${incoming.items.length} item(s)${summaryParts.length ? ` (${summaryParts.join(', ')})` : ''} rendered as inline diffs & canvas ghosts`,
        })

        return incoming
      }

      const formatProposalSummary = (items: ProposalItem[], leadIn: string): string => {
        if (items.length === 0) {
          return `${leadIn}\n\nThe current Draft already covers all candidate changes, so no new proposal items are needed. Tell me in the input box if you want to add new objects, links, or metrics.`
        }
        const itemTitles = items
          .map((i) => `• [${i.changeType.toUpperCase()} ${i.entityType}] ${i.title}`)
          .join('\n')
        return `${leadIn}\n\n${itemTitles}\n\nYou can Edit, Accept, or Reject each item individually, or click "Accept All" at the top to merge into the active Draft (dashed green Ghost cards and links are previewed on the canvas).`
      }

      const msgText = input.message?.trim() ?? ''
      const selectedOptionIds = (input.answers ?? []).flatMap((a) => a.selectedOptionIds)
      const customAnswerText = (input.answers ?? [])
        .map((a) => a.customText?.trim() ?? '')
        .filter(Boolean)
        .join('; ')

      const isAuditIntent =
        Boolean(msgText) &&
        !input.answers?.length &&
        !input.triggerInitialDraft &&
        /audit|diagnos|optimi|gap|health|review|coverage/i.test(msgText)

      const isLinkStrategyIntent =
        Boolean(msgText) &&
        !input.answers?.length &&
        !input.triggerInitialDraft &&
        /link|relation|join|bridge/i.test(msgText) &&
        /how|strategy|approach|mode|choose|ambigu|clarif/i.test(msgText)

      const isLinkDiscoverIntent =
        Boolean(msgText) &&
        !input.answers?.length &&
        !input.triggerInitialDraft &&
        !isLinkStrategyIntent &&
        /link|relation|join|bridge|edge/i.test(msgText)

      const isSplitDisambiguationIntent =
        Boolean(msgText) &&
        !input.answers?.length &&
        !input.triggerInitialDraft &&
        /split|sub-?entit|distinguish|ambigu|clarif|how|strategy/i.test(msgText)

      const isKpiOrFilterIntent =
        Boolean(msgText) &&
        !input.answers?.length &&
        !input.triggerInitialDraft &&
        /kpi|metric|filter|criteria/i.test(msgText)

      if (ekbRequested && !input.answers?.length && !input.triggerInitialDraft) {
        const ekbItems = synthesizeEkbGroundedProposals(ws, userText, ekbDocs)
        const emitted = await emitBatch(
          ekbItems,
          'copilot_refinement',
          `Synthesizing ontology proposals from ${ekbDocs.length} Enterprise Knowledge Base document(s) & verifying OpenMetadata bindings…`,
        )
        const docCitations = ekbDocs
          .map((d) => `• [${d.docId}] ${d.title} (${d.category}) — ${d.summary}`)
          .join('\n')
        replyText = formatProposalSummary(
          emitted.items,
          `Connected to Enterprise Knowledge Base (EKB) and retrieved ${ekbDocs.length} relevant document(s):\n\n${docCitations}\n\nBased on the retrieved EKB knowledge and your live OpenMetadata schemas, I generated ${emitted.items.length} schema-verified modeling proposal(s):`,
        )
      } else if (input.answers?.length && !answeredCluster) {
        // Multi-turn handler honoring single-select, multi-select, and custom free-text answers!
        const chosen = new Set(selectedOptionIds)
        const combinedItems: ProposalItem[] = []

        if (chosen.has('opt_discover_links') || chosen.has('opt_link_fk') || chosen.has('opt_link_bridge')) {
          const linkToolId = nextId('tc')
          onEvent({ type: 'tool_start', id: linkToolId, name: 'discover_fk_and_bridge_links' })
          await delay(150, ctrl.signal)

          const allKnown = collectKnownObjects(ws)
          const physical = inferPhysicalLinksForObjects(ws, allKnown, ws.selectedTables)
          let linkItems = physical
          if (chosen.has('opt_link_fk')) {
            linkItems = physical.filter((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'foreign_key')
          } else if (chosen.has('opt_link_bridge')) {
            linkItems = physical.filter((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'bridge_table')
          }

          if (linkItems.length === 0) {
            const derived = inferDerivedAnalyticalLinks(ws, 2)
            linkItems = chosen.has('opt_link_fk')
              ? derived.filter((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'foreign_key')
              : chosen.has('opt_link_bridge')
                ? derived.filter((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'bridge_table')
                : derived
            if (linkItems.length === 0) linkItems = derived
          }

          // If Lending still lacks Loan Collateral, also surface Collateral + Link when discovering links
          if (
            linkItems.length === 0 &&
            ws.draft.objects.some((o) => o.id === 'obj_loan') &&
            !ws.draft.objects.some((o) => o.id === 'obj_collateral')
          ) {
            const bundle = buildCollateralBundle(ws)
            if (bundle) {
              linkItems.push(
                {
                  id: nextId('prop_item'),
                  entityType: 'object',
                  changeType: 'add',
                  targetId: bundle.obj.id,
                  parentObjectId: null,
                  title: 'Add Object Type "Loan Collateral"',
                  rationale: 'Discovered related table lending.loan_collaterals via FK to lending.loans.',
                  before: null,
                  after: bundle.obj as unknown as Record<string, unknown>,
                  status: 'pending',
                },
                {
                  id: nextId('prop_item'),
                  entityType: 'link',
                  changeType: 'add',
                  targetId: bundle.link.id,
                  parentObjectId: null,
                  title: 'Add Link "Loan → Loan Collateral" (Secured By Collateral)',
                  rationale: 'Direct 1:N FK join on loan_id.',
                  before: null,
                  after: bundle.link as unknown as Record<string, unknown>,
                  status: 'pending',
                },
              )
            }
          }

          combinedItems.push(...linkItems)
          onEvent({
            type: 'tool_result',
            id: linkToolId,
            name: 'discover_fk_and_bridge_links',
            status: 'completed',
            summary: `Resolved ${linkItems.filter((i) => i.entityType === 'link').length} verified Link binding(s)`,
          })
          toolEvents.push({
            id: linkToolId,
            kind: 'tool',
            name: 'discover_fk_and_bridge_links',
            status: 'completed',
            summary: `Discovered ${linkItems.filter((i) => i.entityType === 'link').length} schema-verified Link Type(s)`,
          })
        }

        if (chosen.has('opt_add_collateral')) {
          const bundle = buildCollateralBundle(ws)
          if (bundle) {
            combinedItems.push(
              {
                id: nextId('prop_item'),
                entityType: 'object',
                changeType: 'add',
                targetId: bundle.obj.id,
                parentObjectId: null,
                title: 'Add Object Type "Loan Collateral"',
                rationale: 'Discovered related table lending.loan_collaterals via FK to lending.loans.',
                before: null,
                after: bundle.obj as unknown as Record<string, unknown>,
                status: 'pending',
              },
              {
                id: nextId('prop_item'),
                entityType: 'link',
                changeType: 'add',
                targetId: bundle.link.id,
                parentObjectId: null,
                title: 'Add Link "Loan → Loan Collateral" (Secured By Collateral)',
                rationale: 'Direct 1:N FK join on loan_id.',
                before: null,
                after: bundle.link as unknown as Record<string, unknown>,
                status: 'pending',
              },
              {
                id: nextId('prop_item'),
                entityType: 'metric',
                changeType: 'add',
                targetId: bundle.metric.id,
                parentObjectId: null,
                title: 'Add Metric "Total Collateral Value (USD)"',
                rationale: 'Enables LTV & collateral coverage analytics in NL2SQL.',
                before: null,
                after: bundle.metric as unknown as Record<string, unknown>,
                status: 'pending',
              },
            )
          }
        }

        if (chosen.has('opt_subentity')) {
          combinedItems.push(...synthesizeSplitEntityProposals(ws, 'subentity', customAnswerText))
        } else if (chosen.has('opt_filter')) {
          combinedItems.push(...synthesizeSplitEntityProposals(ws, 'filter', customAnswerText))
        }

        if (chosen.has('opt_add_kpi')) {
          combinedItems.push(...synthesizeKpiAndFilterItems(ws, 'kpi', userText))
        }
        if (chosen.has('opt_add_filter')) {
          combinedItems.push(...synthesizeKpiAndFilterItems(ws, 'filter', userText))
        }
        if (chosen.has(CUSTOM_OPTION_ID)) {
          combinedItems.push(...synthesizeSplitEntityProposals(ws, 'custom', customAnswerText))
        }

        // Fallback if an unrecognized option ID was submitted
        if (combinedItems.length === 0) {
          const fallbackBatch = buildProposalsForTables(ws, ws.selectedTables, 'copilot_refinement', userText)
          combinedItems.push(...fallbackBatch.items)
        }

        const emitted = await emitBatch(
          combinedItems,
          'copilot_refinement',
          'Synthesizing proposals from your selected modeling choices & validating OpenMetadata bindings…',
        )
        replyText = formatProposalSummary(
          emitted.items,
          `Generated ${emitted.items.length} incremental modeling proposal(s) from your selection (with verified table/column and link bindings):`,
        )
      } else if (isAuditIntent) {
        const auditToolId = nextId('tc')
        onEvent({ type: 'tool_start', id: auditToolId, name: 'audit_ontology_coverage' })
        await delay(180, ctrl.signal)
        onEvent({
          type: 'tool_progress',
          id: auditToolId,
          name: 'audit_ontology_coverage',
          summary: 'Checking FK constraints, M:N bridge tables, isolated objects, and KPI coverage…',
        })
        await delay(160, ctrl.signal)

        const audit = buildModelAuditSummary(ws)
        onEvent({
          type: 'tool_result',
          id: auditToolId,
          name: 'audit_ontology_coverage',
          status: 'completed',
          summary: `Audited ${ws.draft.objects.length} objects, ${ws.draft.links.length} links, ${ws.draft.metrics.length} metrics`,
        })
        toolEvents.push({
          id: auditToolId,
          kind: 'tool',
          name: 'audit_ontology_coverage',
          status: 'completed',
          summary: `Inspected ${ws.draft.objects.length} objects & ${ws.draft.links.length} links; prepared multi-select enhancement plan`,
        })

        questions.push(audit.question)
        replyText = audit.summaryText
      } else if (isLinkStrategyIntent) {
        const qToolId = nextId('tc')
        onEvent({ type: 'tool_start', id: qToolId, name: 'ask_modeling_questions' })
        await delay(160, ctrl.signal)
        onEvent({
          type: 'tool_result',
          id: qToolId,
          name: 'ask_modeling_questions',
          status: 'completed',
          summary: 'Prepared link binding strategy card',
        })
        toolEvents.push({
          id: qToolId,
          kind: 'tool',
          name: 'ask_modeling_questions',
          status: 'completed',
          summary: 'Prepared Link binding mode disambiguation card',
        })

        questions.push(
          ensureCustomOption({
            id: nextId('q_link_mode'),
            prompt: `For "${msgText}", which Link binding mode should be prioritized?`,
            multiSelect: false,
            category: 'binding',
            answered: false,
            selectedOptionIds: [],
            customText: '',
            options: [
              {
                id: 'opt_discover_links',
                label: 'Auto-scan all (direct FK + M:N bridge tables + multi-hop shortcuts)',
                description: 'Fill all relationship edges verified against OpenMetadata schemas in one pass',
                recommended: true,
                isCustom: false,
              },
              {
                id: 'opt_link_fk',
                label: 'Generate direct Foreign Key links only (1:N / N:1)',
                description: 'Rely strictly on foreign keys or shared entity primary key columns for joins',
                recommended: false,
                isCustom: false,
              },
              {
                id: 'opt_link_bridge',
                label: 'Prioritize M:N Bridge Table links',
                description: 'Build many-to-many analytical paths through intermediate bridge/fact tables',
                recommended: false,
                isCustom: false,
              },
            ],
          }),
        )
        replyText = `I scanned the current Draft and OpenMetadata foreign key / lineage metadata. Confirm your preferred Link modeling strategy and I will immediately generate Ghost Link proposals:`
      } else if (isLinkDiscoverIntent) {
        const linkToolId = nextId('tc')
        onEvent({ type: 'tool_start', id: linkToolId, name: 'discover_fk_and_bridge_links' })
        await delay(160, ctrl.signal)
        onEvent({
          type: 'tool_progress',
          id: linkToolId,
          name: 'discover_fk_and_bridge_links',
          summary: 'Scanning OpenMetadata PK/FK constraints, bridge tables, and multi-hop lineage paths…',
        })
        await delay(160, ctrl.signal)

        const allKnown = collectKnownObjects(ws)
        const discovered: ProposalItem[] = [
          ...inferPhysicalLinksForObjects(ws, allKnown, ws.selectedTables),
        ]

        // If Lending workspace doesn't yet include Loan Collateral, surface it with its FK link!
        if (
          discovered.length === 0 &&
          ws.draft.objects.some((o) => o.id === 'obj_loan') &&
          !ws.draft.objects.some((o) => o.id === 'obj_collateral')
        ) {
          const bundle = buildCollateralBundle(ws)
          if (bundle) {
            discovered.push(
              {
                id: nextId('prop_item'),
                entityType: 'object',
                changeType: 'add',
                targetId: bundle.obj.id,
                parentObjectId: null,
                title: 'Add Object Type "Loan Collateral"',
                rationale: 'Discovered related table lending.loan_collaterals via FK to lending.loans.',
                before: null,
                after: bundle.obj as unknown as Record<string, unknown>,
                status: 'pending',
              },
              {
                id: nextId('prop_item'),
                entityType: 'link',
                changeType: 'add',
                targetId: bundle.link.id,
                parentObjectId: null,
                title: 'Add Link "Loan → Loan Collateral" (Secured By Collateral)',
                rationale: 'Direct 1:N FK join on loan_id.',
                before: null,
                after: bundle.link as unknown as Record<string, unknown>,
                status: 'pending',
              },
            )
          }
        }

        // Also discover schema-verified 2-hop bridge / implicit FK links
        if (discovered.filter((i) => i.entityType === 'link').length < 2) {
          discovered.push(...inferDerivedAnalyticalLinks(ws, 2))
        }

        onEvent({
          type: 'tool_result',
          id: linkToolId,
          name: 'discover_fk_and_bridge_links',
          status: 'completed',
          summary: `Found ${discovered.filter((i) => i.entityType === 'link').length} new Link candidate(s)`,
        })
        toolEvents.push({
          id: linkToolId,
          kind: 'tool',
          name: 'discover_fk_and_bridge_links',
          status: 'completed',
          summary: `Matched ${discovered.filter((i) => i.entityType === 'link').length} verified Link binding(s) from FK & bridge schemas`,
        })

        const emitted = await emitBatch(
          discovered,
          'copilot_refinement',
          'Verifying source/target join columns and bridge keys against OpenMetadata…',
        )

        questions.push(
          ensureCustomOption({
            id: nextId('q_post_links'),
            prompt: 'Newly discovered Links are rendered as dashed green lines on the canvas. Would you like to add these semantic capabilities next?',
            multiSelect: true,
            category: 'rule',
            answered: false,
            selectedOptionIds: [],
            customText: '',
            options: [
              {
                id: 'opt_add_kpi',
                label: 'Add cross-entity KPI metrics along the new link paths',
                description: 'Generate aggregate metrics for linked objects with column-level lineage',
                recommended: true,
                isCustom: false,
              },
              {
                id: 'opt_add_filter',
                label: 'Add reusable Business Filters',
                description: 'Generate reusable WHERE conditions from low-cardinality enum values',
                recommended: false,
                isCustom: false,
              },
            ],
          }),
        )

        replyText = formatProposalSummary(
          emitted.items,
          `Analyzed OpenMetadata foreign keys and bridge tables and generated ${emitted.items.filter((i) => i.entityType === 'link').length} new Link proposal(s) (${emitted.items.length} total change(s)):`,
        )
      } else if (isSplitDisambiguationIntent) {
        const qToolId = nextId('tc')
        onEvent({ type: 'tool_start', id: qToolId, name: 'ask_modeling_questions' })
        await delay(180, ctrl.signal)
        onEvent({
          type: 'tool_result',
          id: qToolId,
          name: 'ask_modeling_questions',
          status: 'completed',
          summary: 'Prepared 1 disambiguation card',
        })
        toolEvents.push({
          id: qToolId,
          kind: 'tool',
          name: 'ask_modeling_questions',
          status: 'completed',
          summary: 'Prepared 1 modeling preference card',
        })

        const primaryObj =
          ws.draft.objects.find((o) => /loan|customer/i.test(o.apiName)) ?? ws.draft.objects[0]
        questions.push(
          ensureCustomOption({
            id: nextId('q_disambig'),
            prompt: `For "${msgText}", how would you like to structure the semantic model in ${ws.name}?`,
            multiSelect: false,
            category: 'disambiguation',
            answered: false,
            selectedOptionIds: [],
            customText: '',
            options: [
              {
                id: 'opt_filter',
                label: `Keep a unified ${primaryObj?.displayName ?? 'primary entity'} and segment via Business Filters`,
                description: 'Avoid redundant table bindings; NL2SQL reuses a single JOIN path and injects WHERE conditions',
                recommended: true,
                isCustom: false,
              },
              {
                id: 'opt_subentity',
                label: `Split into dedicated sub-Object Types (with Row Filter) and inherit connected Links`,
                description: 'Each sub-entity gets its own business description, synonyms, inherited FK edges, and dedicated metrics',
                recommended: false,
                isCustom: false,
              },
            ],
          }),
        )
        replyText = `I reviewed the active Draft and OpenMetadata schemas. Confirm your preferred modeling approach before I emit proposals (or select "${CUSTOM_OPTION_LABEL}" to enter custom instructions):`
      } else if (isKpiOrFilterIntent) {
        const wantsKpi = /kpi|metric/i.test(msgText)
        const wantsFilter = /filter|criteria/i.test(msgText)
        const mode: 'kpi' | 'filter' | 'both' =
          wantsKpi && !wantsFilter ? 'kpi' : wantsFilter && !wantsKpi ? 'filter' : 'both'
        const items = synthesizeKpiAndFilterItems(ws, mode, msgText)
        const emitted = await emitBatch(
          items,
          'copilot_refinement',
          'Generating SQL-verified metrics & PII-safe business filters…',
        )
        replyText = formatProposalSummary(
          emitted.items,
          `Generated ${emitted.items.length} metric/filter proposal(s) from numeric columns and PII-safe enum fields:`,
        )
      } else {
        const targetFqns = answeredCluster ? answeredCluster.tableFqns : ws.selectedTables
        const built = buildProposalsForTables(
          ws,
          targetFqns,
          answeredCluster
            ? 'cluster_draft'
            : input.triggerInitialDraft
              ? 'initial_draft'
              : 'copilot_refinement',
          userText,
        )
        const emitted = await emitBatch(
          built.items,
          built.source,
          'Validating candidate Object Types, FK/Bridge Links, and column bindings against OpenMetadata…',
        )

        if (answeredCluster) {
          answeredCluster.drafted = true
          const remaining = session.clusters.filter((c) => !c.drafted)
          if (remaining.length > 0) {
            questions.push(
              ensureCustomOption({
                id: nextId('q_cluster_next'),
                prompt: `Draft proposal for "${answeredCluster.name}" is ready. Which business theme would you like to draft next?`,
                multiSelect: false,
                category: 'cluster_selection',
                answered: false,
                selectedOptionIds: [],
                customText: '',
                options: remaining.map((c, idx) => ({
                  id: c.id,
                  label: `${c.name} (${c.tableFqns.length} tables)`,
                  description: c.description,
                  recommended: idx === 0,
                  isCustom: false,
                })),
              }),
            )
          }
        } else if (input.triggerInitialDraft) {
          questions.push(
            ensureCustomOption({
              id: nextId('q_post_draft'),
              prompt: 'Suggested Objects and Links are rendered as Ghost cards and inline diffs. Which enhancements would you like to add next (multi-select)?',
              multiSelect: true,
              category: 'rule',
              answered: false,
              selectedOptionIds: [],
              customText: '',
              options: [
                {
                  id: 'opt_discover_links',
                  label: 'Discover additional multi-hop bridge / implicit FK Links',
                  description: 'Add analytical shortcut paths from bridge tables and shared entity keys',
                  recommended: true,
                  isCustom: false,
                },
                {
                  id: 'opt_add_kpi',
                  label: 'Auto-generate core aggregate KPI metrics',
                  description: 'Create standardized SUM / AVG metrics with lineage from numeric fields',
                  recommended: true,
                  isCustom: false,
                },
                {
                  id: 'opt_add_filter',
                  label: 'Add reusable Business Filters from enum values',
                  description: 'Generate standard WHERE filters from PII-safe low-cardinality enums',
                  recommended: false,
                  isCustom: false,
                },
              ],
            }),
          )
        }

        const linkCount = emitted.items.filter((i) => i.entityType === 'link').length
        const objCount = emitted.items.filter((i) => i.entityType === 'object').length
        const detailBadge =
          objCount > 0 || linkCount > 0
            ? ` (${objCount} Object(s), ${linkCount} Link(s))`
            : ''
        replyText = formatProposalSummary(
          emitted.items,
          `Generated ${emitted.items.length} incremental modeling proposal(s)${detailBadge} from the active Draft and OpenMetadata catalog, synced to the Proposal Review Bar and canvas Ghost previews:`,
        )
      }

      // Stream text deltas smoothly
      const chunks = replyText.match(/.{1,24}/gs) ?? [replyText]
      for (const chunk of chunks) {
        onEvent({ type: 'text_delta', delta: chunk })
        await delay(18, ctrl.signal)
      }

      session.messages.push({
        id: nextId('msg'),
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
        questions,
        proposalBatchId: emittedProposalId,
        toolEvents,
      })
      session.updatedAt = new Date().toISOString()

      const response: CopilotTurnResponse = copilotTurnResponseSchema.parse({
        session: cloneData(session),
        proposal: activeProposal ? cloneData(activeProposal) : null,
        clustered: Boolean(answeredCluster),
      })
      onEvent({ type: 'turn_completed', response })
      return response
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return null
      }
      throw err
    } finally {
      state.activeStreams.delete(workspaceId)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  },

  async cancelCopilotTurn(workspaceId: string): Promise<void> {
    const ctrl = state.activeStreams.get(workspaceId)
    if (ctrl) {
      ctrl.abort()
      state.activeStreams.delete(workspaceId)
    }
  },

  async validatePrePublish(workspaceId: string): Promise<PrePublishValidationReport> {
    await delay(140)
    const ws = requireWorkspace(workspaceId)
    return computePrePublishValidation(ws)
  },

  async listVersions(workspaceId: string): Promise<OntologyVersionRecord[]> {
    await delay(60)
    const ws = requireWorkspace(workspaceId)
    const list = state.versions.get(workspaceId) ?? []
    return list
      .map((v) => ({ ...cloneData(v), isActive: v.id === ws.activeVersionId }))
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((v) => ontologyVersionRecordSchema.parse(v))
  },

  async createVersion(
    workspaceId: string,
    rawInput: CreateVersionInput,
  ): Promise<{ version: OntologyVersionRecord; validation: PrePublishValidationReport }> {
    await delay(180)
    const input = createVersionInputSchema.parse(rawInput ?? {})
    const ws = requireWorkspace(workspaceId)
    const validation = computePrePublishValidation(ws)

    if (!validation.canPublish) {
      throw new ApiError(
        `Publish blocked by ${validation.blockingErrors.length} error(s): ${validation.blockingErrors[0]?.message}`,
        422,
      )
    }
    if (validation.requiresWarningConfirmation && !input.confirmWarnings) {
      throw new ApiError(
        `Pre-publish check found ${validation.warnings.length} warning(s). Explicitly confirm warnings to proceed.`,
        409,
      )
    }

    const list = state.versions.get(workspaceId) ?? []
    const nextNum = list.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1
    const now = new Date().toISOString()
    const versionId = `ver_${workspaceId}_v${nextNum}`

    const created: OntologyVersionRecord = {
      id: versionId,
      workspaceId,
      versionNumber: nextNum,
      releaseNotes: input.releaseNotes ?? '',
      operatorName: input.operatorName?.trim() || 'Data Steward',
      snapshot: cloneData(ws.draft),
      syncStatus: 'LOCAL_ONLY',
      syncDetails: null,
      isActive: true,
      createdAt: now,
    }

    for (const prev of list) prev.isActive = false
    list.unshift(created)
    state.versions.set(workspaceId, list)
    ws.activeVersionId = versionId
    ws.updatedAt = now
    syncWorkspaceCounts(ws)

    let finalVersion = created
    if (input.syncToOpenMetadata) {
      finalVersion = await mockStudioApi.syncVersion(workspaceId, versionId)
    }

    return {
      version: ontologyVersionRecordSchema.parse(cloneData(finalVersion)),
      validation,
    }
  },

  async diffVersions(
    workspaceId: string,
    fromRef: string,
    toRef: string,
  ): Promise<VersionDiffResult> {
    await delay(70)
    const ws = requireWorkspace(workspaceId)
    const versions = state.versions.get(workspaceId) ?? []

    const resolveRef = (ref: string): { label: string; draft: OntologyDraft } => {
      const norm = ref.trim().toLowerCase()
      if (norm === 'draft') return { label: 'Draft', draft: ws.draft }
      if (norm === 'active') {
        const active = ws.activeVersionId
          ? versions.find((v) => v.id === ws.activeVersionId)
          : null
        if (!active) return { label: 'Empty (No Published Version)', draft: createEmptyDraft() }
        return { label: `v${active.versionNumber} (Active)`, draft: active.snapshot }
      }
      const byId = versions.find((v) => v.id === ref)
      if (byId) return { label: `v${byId.versionNumber}`, draft: byId.snapshot }
      const m = norm.match(/^v?(\d+)$/)
      if (m) {
        const byNum = versions.find((v) => v.versionNumber === Number.parseInt(m[1], 10))
        if (byNum) return { label: `v${byNum.versionNumber}`, draft: byNum.snapshot }
      }
      throw new ApiError(`Version reference "${ref}" was not found.`, 404)
    }

    const from = resolveRef(fromRef)
    const to = resolveRef(toRef)
    return versionDiffResultSchema.parse(
      computeOntologyDiff(from.draft, to.draft, from.label, to.label),
    )
  },

  async syncVersion(workspaceId: string, versionId: string): Promise<OntologyVersionRecord> {
    await delay(280)
    const ws = requireWorkspace(workspaceId)
    const list = state.versions.get(workspaceId) ?? []
    const ver = list.find((v) => v.id === versionId)
    if (!ver) throw new ApiError(`Version "${versionId}" was not found.`, 404)
    if (!state.omConfig.configured) {
      throw new ApiError('Configure OpenMetadata connection before syncing.', 400)
    }

    const now = new Date().toISOString()
    const glossaryFqn = `StewardOntology_${workspaceId}`
    ver.syncStatus = 'SYNCED'
    ver.syncDetails = {
      glossaryFqn,
      managedTermFqns: ver.snapshot.objects.map((o) => `${glossaryFqn}.${o.apiName}`),
      managedMetricFqns: ver.snapshot.metrics.map((m) => `${workspaceId}__${m.apiName}`),
      managedTableFqns: ver.snapshot.objects
        .map((o) => o.binding?.primaryTableFqn ?? '')
        .filter(Boolean),
      pendingApprovalItems: [],
      steps: [
        {
          step: 'Upsert Ontology Glossary',
          entityType: 'glossary',
          entityFqn: glossaryFqn,
          action: 'upsert',
          status: 'ok',
          message: `Synced ${glossaryFqn} (v${ver.versionNumber})`,
        },
        {
          step: `Project ${ver.snapshot.objects.length} Objects & ${ver.snapshot.links.length} Links`,
          entityType: 'glossaryTerm',
          entityFqn: `${glossaryFqn}.*`,
          action: 'upsert',
          status: 'ok',
          message: 'Projected semantic terms and physical binding specs',
        },
        {
          step: `Sync ${ver.snapshot.metrics.length} Native Metrics`,
          entityType: 'metric',
          entityFqn: `${workspaceId}__*`,
          action: 'upsert',
          status: 'ok',
          message: 'Upserted OpenMetadata metrics and table lineage',
        },
      ],
      errorMessage: null,
      syncedAt: now,
    }
    ws.updatedAt = now
    return ontologyVersionRecordSchema.parse(cloneData({ ...ver, isActive: ver.id === ws.activeVersionId }))
  },

  async rollbackVersion(workspaceId: string, versionId: string): Promise<OntologyVersionRecord> {
    await delay(220)
    const ws = requireWorkspace(workspaceId)
    const list = state.versions.get(workspaceId) ?? []
    const target = list.find((v) => v.id === versionId)
    if (!target) throw new ApiError(`Version "${versionId}" was not found.`, 404)

    for (const v of list) v.isActive = v.id === versionId
    ws.activeVersionId = versionId
    ws.draft = cloneData(target.snapshot)
    ws.updatedAt = new Date().toISOString()
    syncWorkspaceCounts(ws)

    return mockStudioApi.syncVersion(workspaceId, versionId)
  },

  async listSandboxSessions(workspaceId: string): Promise<SandboxSession[]> {
    await delay(50)
    requireWorkspace(workspaceId)
    const list = state.sandboxSessions.get(workspaceId) ?? []
    return list
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => sandboxSessionSchema.parse(cloneData(s)))
  },

  async createSandboxSession(rawInput: CreateSandboxSessionInput): Promise<SandboxSession> {
    await delay(40)
    const input = createSandboxSessionInputSchema.parse(rawInput)
    requireWorkspace(input.workspaceId)
    const list = state.sandboxSessions.get(input.workspaceId) ?? []
    const now = new Date().toISOString()
    const created: SandboxSession = {
      id: nextId('sess'),
      workspaceId: input.workspaceId,
      title: input.title?.trim() || `New Session #${list.length + 1}`,
      mode: input.mode,
      versionId: input.versionId ?? null,
      versionLabel: input.versionLabel?.trim() || (input.mode === 'published' ? 'Published' : 'Draft'),
      description: 'Interactive NL2SQL workflow evaluation session.',
      tags: ['Interactive'],
      createdAt: now,
      updatedAt: now,
      traces: [],
    }
    state.sandboxSessions.set(input.workspaceId, [created, ...list])
    return sandboxSessionSchema.parse(cloneData(created))
  },

  async deleteSandboxSession(workspaceId: string, sessionId: string): Promise<void> {
    await delay(40)
    requireWorkspace(workspaceId)
    const list = state.sandboxSessions.get(workspaceId) ?? []
    const filtered = list.filter((s) => s.id !== sessionId)
    state.sandboxSessions.set(workspaceId, filtered)
    const hist = state.sandboxHistory.get(workspaceId) ?? []
    state.sandboxHistory.set(
      workspaceId,
      hist.filter((t) => t.sessionId !== sessionId),
    )
  },

  async runSandboxQuery(input: SandboxQueryInput): Promise<SandboxTrace> {
    await delay(260)
    const ws = requireWorkspace(input.workspaceId)
    return runMockSandbox(ws, input)
  },

  async streamSandboxQuery(
    input: SandboxQueryInput,
    onEvent: (event: SandboxStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<SandboxTrace | null> {
    const ws = requireWorkspace(input.workspaceId)
    const trace = computeMockSandboxTrace(ws, input)
    try {
      await streamTraceWorkflowEvents(trace, onEvent, delay, signal, 1)
      persistMockSandboxTrace(ws, trace)
      return sandboxTraceSchema.parse(cloneData(trace))
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null
      onEvent({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to execute sandbox workflow.',
      })
      throw err
    }
  },

  async listSandboxHistory(workspaceId: string): Promise<SandboxTrace[]> {
    await delay(60)
    requireWorkspace(workspaceId)
    const hist = state.sandboxHistory.get(workspaceId) ?? []
    return hist.map((item) => sandboxTraceSchema.parse(cloneData(item)))
  },
}
