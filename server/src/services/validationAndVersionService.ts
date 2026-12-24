import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import type { Parser as SqlParser } from 'node-sql-parser'
import {
  computeOntologyDiff,
  ontologyDraftSchema,
  releaseSyncDetailsSchema,
  type CatalogTableDetail,
  type CreateVersionInput,
  type OntologyDraft,
  type OntologyVersionRecord,
  type PrePublishValidationReport,
  type ReleaseSyncDetails,
  type ReleaseSyncStatus,
  type ValidationIssue,
  type VersionDiffResult,
} from '@shared'
import type { DatabaseAdapter } from '../db/adapter.js'
import type { OpenMetadataSettingsService } from './openmetadataSettings.js'
import type { OntologyWorkspaceService } from './ontologyWorkspaceService.js'
import type { SchemaDriftService } from './schemaDriftService.js'

const require = createRequire(import.meta.url)
const { Parser } = require('node-sql-parser') as { Parser: typeof SqlParser }
const sqlParser = new Parser()

interface VersionRow extends Record<string, unknown> {
  id: string
  workspace_id: string
  version_number: number
  release_notes: string
  operator_name: string
  snapshot_json: string
  sync_status: string
  sync_details_json: string | null
  created_at: string
}

function httpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

function extractColumnName(colField: unknown): string | null {
  if (typeof colField === 'string') return colField
  if (colField && typeof colField === 'object') {
    const rec = colField as { expr?: { value?: unknown }; value?: unknown }
    if (typeof rec.expr?.value === 'string') return rec.expr.value
    if (typeof rec.value === 'string') return rec.value
  }
  return null
}

function extractColumnRefsFromAst(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) extractColumnRefsFromAst(item, out)
    return
  }
  const rec = node as Record<string, unknown>
  if (rec.type === 'column_ref') {
    const colName = extractColumnName(rec.column)
    if (colName && colName !== '*') {
      out.add(colName.toLowerCase())
    }
  }
  for (const val of Object.values(rec)) {
    extractColumnRefsFromAst(val, out)
  }
}

export function validateSqlExpression(
  sql: string,
  kind: 'metric' | 'where',
  knownColumns: Set<string>,
): { validSyntax: boolean; error?: string; unknownColumns: string[] } {
  const trimmed = sql.trim()
  if (!trimmed) {
    return { validSyntax: false, error: 'SQL expression cannot be empty.', unknownColumns: [] }
  }
  const wrapped =
    kind === 'metric'
      ? `SELECT ${trimmed} AS metric_val FROM __t`
      : `SELECT 1 FROM __t WHERE ${trimmed}`
  try {
    const ast = sqlParser.astify(wrapped, { database: 'PostgresQL' })
    const refs = new Set<string>()
    extractColumnRefsFromAst(ast, refs)
    const unknownColumns =
      knownColumns.size > 0
        ? Array.from(refs).filter((col) => !knownColumns.has(col))
        : []
    return { validSyntax: true, unknownColumns }
  } catch (err) {
    return {
      validSyntax: false,
      error: err instanceof Error ? err.message : 'Invalid SQL syntax',
      unknownColumns: [],
    }
  }
}

export class ValidationAndVersionService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly workspaces: OntologyWorkspaceService,
    private readonly driftService: SchemaDriftService,
    private readonly omSettings: OpenMetadataSettingsService,
  ) {}

  private mapVersionRow(row: VersionRow, activeVersionId: string | null): OntologyVersionRecord {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      versionNumber: Number(row.version_number),
      releaseNotes: row.release_notes,
      operatorName: row.operator_name,
      snapshot: ontologyDraftSchema.parse(JSON.parse(row.snapshot_json)),
      syncStatus: row.sync_status as ReleaseSyncStatus,
      syncDetails: row.sync_details_json
        ? releaseSyncDetailsSchema.parse(JSON.parse(row.sync_details_json))
        : null,
      isActive: row.id === activeVersionId,
      createdAt: row.created_at,
    }
  }

  async validatePrePublish(workspaceId: string): Promise<PrePublishValidationReport> {
    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const draft = workspace.draft
    const driftReport = await this.driftService.checkWorkspaceDrift(workspaceId)

    const blockingErrors: ValidationIssue[] = []
    const warnings: ValidationIssue[] = []
    let seq = 0

    const addError = (issue: Omit<ValidationIssue, 'id' | 'severity'>) => {
      blockingErrors.push({ id: `val_err_${++seq}`, severity: 'error', ...issue })
    }
    const addWarning = (issue: Omit<ValidationIssue, 'id' | 'severity'>) => {
      warnings.push({ id: `val_warn_${++seq}`, severity: 'warning', ...issue })
    }

    // Blocking Rule 1: Unresolved pending AI proposals
    if (workspace.pendingProposalCount > 0) {
      addError({
        code: 'PENDING_PROPOSALS',
        entityKind: 'proposal',
        entityId: null,
        parentObjectId: null,
        entityName: 'Pending AI Proposals',
        message: `There are ${workspace.pendingProposalCount} unresolved AI proposal item(s). Accept or reject all pending proposals before publishing.`,
      })
    }

    // Blocking Rule 2: Schema drift errors from OpenMetadata
    for (const drift of driftReport.issues) {
      if (drift.severity === 'error') {
        addError({
          code: 'SCHEMA_DRIFT',
          entityKind:
            drift.entityKind === 'selectedTable' ? 'workspace' : drift.entityKind,
          entityId: drift.entityId,
          parentObjectId: drift.parentObjectId ?? null,
          entityName: drift.entityName,
          message: drift.message,
        })
      }
    }

    const objById = new Map(draft.objects.map((o) => [o.id, o]))

    // Blocking Rule 3: Object Types must have a primary table AND primary key property
    for (const obj of draft.objects) {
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

      const hasPk = obj.properties.some((p) => p.isPrimaryKey)
      if (!hasPk) {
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

      // Warning Rule 1: Logical properties without physical column bindings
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

    // Blocking Rule 4: Link Types must reference valid source/target Objects AND have join columns/bridge configured
    for (const link of draft.links) {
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

      const binding = link.binding
      const hasFkPairs =
        binding?.mode === 'foreign_key' &&
        binding.joinColumns.some((p) => p.sourceColumn.trim() && p.targetColumn.trim())
      const hasBridge =
        binding?.mode === 'bridge_table' &&
        Boolean(
          binding.bridgeTableFqn.trim() &&
            binding.sourceKeyColumn.trim() &&
            binding.bridgeSourceColumn.trim() &&
            binding.bridgeTargetColumn.trim() &&
            binding.targetKeyColumn.trim(),
        )

      if (!hasFkPairs && !hasBridge) {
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

    // Helper: gather all known column names for a set of table FQNs from live OpenMetadata schemas
    const collectKnownCols = (
      tableFqns: string[],
      fallbackObjId?: string | null,
      tableSchemas: Record<string, CatalogTableDetail> = driftReport.tableSchemas,
    ): Set<string> => {
      const fqns = new Set(tableFqns)
      if (fallbackObjId) {
        const obj = objById.get(fallbackObjId)
        if (obj?.binding?.primaryTableFqn) fqns.add(obj.binding.primaryTableFqn)
        for (const ext of obj?.binding?.extensionTables ?? []) fqns.add(ext.tableFqn)
      }
      const cols = new Set<string>()
      for (const fqn of fqns) {
        const tbl = tableSchemas[fqn]
        if (!tbl) continue
        for (const col of tbl.columns) cols.add(col.name.toLowerCase())
      }
      return cols
    }

    // Blocking Rule 5: Metrics & Business Filters SQL syntax + column references
    for (const metric of draft.metrics) {
      const knownCols = collectKnownCols(metric.sourceTableFqns, metric.objectTypeId)
      const check = validateSqlExpression(metric.sqlExpression, 'metric', knownCols)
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

    for (const flt of draft.businessFilters) {
      const knownCols = collectKnownCols(flt.sourceTableFqns, flt.objectTypeId)
      const check = validateSqlExpression(flt.whereSql, 'where', knownCols)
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

    // Warning Rule 3: Remote OpenMetadata drift on managed Glossary/Terms since last publish
    if (workspace.activeVersionId) {
      const activeVersion = await this.getVersionById(workspaceId, workspace.activeVersionId)
      const glossaryFqn = activeVersion?.syncDetails?.glossaryFqn
      if (activeVersion && glossaryFqn) {
        try {
          const client = await this.omSettings.getClient()
          const remoteGlossary = await client.requestJson<{
            extension?: { ontologyVersion?: string }
            updatedBy?: string
          }>(`/glossaries/name/${encodeURIComponent(glossaryFqn)}?fields=extension`)
          const remoteVer = remoteGlossary.extension?.ontologyVersion
          if (remoteVer && remoteVer !== `v${activeVersion.versionNumber}`) {
            addWarning({
              code: 'REMOTE_OM_DRIFT',
              entityKind: 'openmetadata',
              entityId: glossaryFqn,
              parentObjectId: null,
              entityName: glossaryFqn,
              message: `Remote OpenMetadata glossary "${glossaryFqn}" has extension.ontologyVersion="${remoteVer}" (expected "v${activeVersion.versionNumber}"). Someone may have edited it outside Studio.`,
            })
          }
        } catch {
          // Ignore if remote glossary not yet created or unreachable
        }
      }
    }

    return {
      workspaceId,
      checkedAt: new Date().toISOString(),
      canPublish: blockingErrors.length === 0,
      requiresWarningConfirmation: blockingErrors.length === 0 && warnings.length > 0,
      blockingErrors,
      warnings,
    }
  }

  async listVersions(workspaceId: string): Promise<OntologyVersionRecord[]> {
    const ws = await this.workspaces.getWorkspace(workspaceId)
    const rows = await this.db.query<VersionRow>(
      'SELECT * FROM ontology_versions WHERE workspace_id = $1 ORDER BY version_number DESC',
      [workspaceId],
    )
    return rows.map((r) => this.mapVersionRow(r, ws.activeVersionId))
  }

  async getVersionById(
    workspaceId: string,
    versionId: string,
  ): Promise<OntologyVersionRecord | null> {
    const ws = await this.workspaces.getWorkspace(workspaceId)
    const row = await this.db.queryOne<VersionRow>(
      'SELECT * FROM ontology_versions WHERE workspace_id = $1 AND id = $2',
      [workspaceId, versionId],
    )
    return row ? this.mapVersionRow(row, ws.activeVersionId) : null
  }

  async createVersionSnapshot(
    workspaceId: string,
    input: CreateVersionInput,
  ): Promise<{ version: OntologyVersionRecord; validation: PrePublishValidationReport }> {
    const validation = await this.validatePrePublish(workspaceId)
    if (!validation.canPublish) {
      const err = httpError(
        `Publish blocked by ${validation.blockingErrors.length} error(s): ${validation.blockingErrors[0]?.message}`,
        422,
      )
      throw err
    }

    if (validation.requiresWarningConfirmation && !input.confirmWarnings) {
      throw httpError(
        `Pre-publish check found ${validation.warnings.length} warning(s). Explicitly confirm warnings (confirmWarnings=true) to proceed.`,
        409,
      )
    }

    const workspace = await this.workspaces.getWorkspace(workspaceId)
    const maxRow = await this.db.queryOne<{ max_ver: number }>(
      'SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM ontology_versions WHERE workspace_id = $1',
      [workspaceId],
    )
    const nextVersionNumber = Number(maxRow?.max_ver ?? 0) + 1
    const versionId = `ver_${workspaceId}_v${nextVersionNumber}_${crypto.randomUUID().slice(0, 5)}`
    const now = new Date().toISOString()

    // Deep-freeze immutable JSON snapshot of current Draft
    const immutableSnapshotJson = JSON.stringify(structuredClone(workspace.draft))

    await this.db.transaction(async (tx) => {
      await tx.execute(
        `INSERT INTO ontology_versions (
          id, workspace_id, version_number, release_notes, operator_name,
          snapshot_json, sync_status, sync_details_json, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          versionId,
          workspaceId,
          nextVersionNumber,
          input.releaseNotes ?? '',
          input.operatorName?.trim() || 'Data Steward',
          immutableSnapshotJson,
          'LOCAL_ONLY',
          null,
          now,
        ],
      )
      await tx.execute(
        'UPDATE ontology_workspaces SET active_version_id = $1, updated_at = $2 WHERE id = $3',
        [versionId, now, workspaceId],
      )
    })

    const created = await this.getVersionById(workspaceId, versionId)
    if (!created) throw httpError('Failed to reload created version snapshot.', 500)
    return { version: created, validation }
  }

  async updateVersionSyncState(
    workspaceId: string,
    versionId: string,
    syncStatus: ReleaseSyncStatus,
    syncDetails: ReleaseSyncDetails,
    setActive = false,
  ): Promise<OntologyVersionRecord> {
    await this.db.execute(
      'UPDATE ontology_versions SET sync_status = $1, sync_details_json = $2 WHERE workspace_id = $3 AND id = $4',
      [syncStatus, JSON.stringify(syncDetails), workspaceId, versionId],
    )
    if (setActive) {
      await this.db.execute(
        'UPDATE ontology_workspaces SET active_version_id = $1, updated_at = $2 WHERE id = $3',
        [versionId, new Date().toISOString(), workspaceId],
      )
    }
    const updated = await this.getVersionById(workspaceId, versionId)
    if (!updated) throw httpError(`Version "${versionId}" not found.`, 404)
    return updated
  }

  async resolveRefToDraft(
    workspaceId: string,
    ref: string,
  ): Promise<{ label: string; draft: OntologyDraft }> {
    const ws = await this.workspaces.getWorkspace(workspaceId)
    const normalized = ref.trim().toLowerCase()

    if (normalized === 'draft') {
      return { label: 'Draft', draft: ws.draft }
    }
    if (normalized === 'active') {
      if (!ws.activeVersionId) {
        return { label: 'Empty (No Published Version)', draft: { objects: [], links: [], metrics: [], businessFilters: [] } }
      }
      const active = await this.getVersionById(workspaceId, ws.activeVersionId)
      if (!active) throw httpError('Active version snapshot not found.', 404)
      return { label: `v${active.versionNumber} (Active)`, draft: active.snapshot }
    }

    const versions = await this.listVersions(workspaceId)
    const byId = versions.find((v) => v.id === ref)
    if (byId) return { label: `v${byId.versionNumber}`, draft: byId.snapshot }

    const numMatch = normalized.match(/^v?(\d+)$/)
    if (numMatch) {
      const targetNum = Number.parseInt(numMatch[1], 10)
      const byNum = versions.find((v) => v.versionNumber === targetNum)
      if (byNum) return { label: `v${byNum.versionNumber}`, draft: byNum.snapshot }
    }

    throw httpError(`Version reference "${ref}" was not found.`, 404)
  }

  async diffVersions(
    workspaceId: string,
    fromRef: string,
    toRef: string,
  ): Promise<VersionDiffResult> {
    const [from, to] = await Promise.all([
      this.resolveRefToDraft(workspaceId, fromRef),
      this.resolveRefToDraft(workspaceId, toRef),
    ])
    return computeOntologyDiff(from.draft, to.draft, from.label, to.label)
  }
}
