import { z } from 'zod'
import { ontologyDraftSchema, type OntologyDraft } from './ontology.js'

export const validationIssueSchema = z.object({
  id: z.string(),
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  entityKind: z.enum([
    'workspace',
    'proposal',
    'object',
    'property',
    'link',
    'metric',
    'businessFilter',
    'openmetadata',
  ]),
  entityId: z.string().nullable().default(null),
  parentObjectId: z.string().nullable().default(null),
  entityName: z.string(),
  message: z.string(),
})
export type ValidationIssue = z.infer<typeof validationIssueSchema>

export const prePublishValidationReportSchema = z.object({
  workspaceId: z.string(),
  checkedAt: z.string(),
  canPublish: z.boolean(),
  requiresWarningConfirmation: z.boolean(),
  blockingErrors: z.array(validationIssueSchema),
  warnings: z.array(validationIssueSchema),
})
export type PrePublishValidationReport = z.infer<typeof prePublishValidationReportSchema>

export const releaseSyncStatusSchema = z.enum([
  'LOCAL_ONLY',
  'SYNCING',
  'SYNCED',
  'SYNC_FAILED',
  'IN_REVIEW',
])
export type ReleaseSyncStatus = z.infer<typeof releaseSyncStatusSchema>

export const releaseSyncStepSchema = z.object({
  step: z.string(),
  entityType: z.string(),
  entityFqn: z.string(),
  action: z.enum(['upsert', 'patch_tags', 'lineage', 'delete', 'check_review']),
  status: z.enum(['ok', 'failed', 'in_review']),
  message: z.string().optional(),
})
export type ReleaseSyncStep = z.infer<typeof releaseSyncStepSchema>

export const releaseSyncDetailsSchema = z.object({
  glossaryFqn: z.string().optional(),
  managedTermFqns: z.array(z.string()).default([]),
  managedMetricFqns: z.array(z.string()).default([]),
  managedTableFqns: z.array(z.string()).default([]),
  pendingApprovalItems: z.array(z.string()).default([]),
  steps: z.array(releaseSyncStepSchema).default([]),
  errorMessage: z.string().nullable().default(null),
  syncedAt: z.string().nullable().default(null),
})
export type ReleaseSyncDetails = z.infer<typeof releaseSyncDetailsSchema>

export const ontologyVersionRecordSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  versionNumber: z.number().int().positive(),
  releaseNotes: z.string(),
  operatorName: z.string(),
  snapshot: ontologyDraftSchema,
  syncStatus: releaseSyncStatusSchema,
  syncDetails: releaseSyncDetailsSchema.nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
})
export type OntologyVersionRecord = z.infer<typeof ontologyVersionRecordSchema>

export const createVersionInputSchema = z.object({
  releaseNotes: z.string().default(''),
  operatorName: z.string().trim().min(1).default('Data Steward'),
  confirmWarnings: z.boolean().default(false),
  syncToOpenMetadata: z.boolean().default(false),
})
export type CreateVersionInput = z.infer<typeof createVersionInputSchema>

export const versionDiffEntrySchema = z.object({
  entityKind: z.enum(['object', 'property', 'link', 'metric', 'businessFilter']),
  changeType: z.enum(['added', 'modified', 'removed']),
  entityId: z.string(),
  parentObjectId: z.string().nullable().default(null),
  name: z.string(),
  changedFields: z.array(z.string()).default([]),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
})
export type VersionDiffEntry = z.infer<typeof versionDiffEntrySchema>

export const versionDiffResultSchema = z.object({
  fromLabel: z.string(),
  toLabel: z.string(),
  summary: z.object({
    added: z.number().int().nonnegative(),
    modified: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
  }),
  entries: z.array(versionDiffEntrySchema),
})
export type VersionDiffResult = z.infer<typeof versionDiffResultSchema>

function diffObjectFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  ignoreKeys: Set<string> = new Set(['position', 'properties']),
): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  const changed: string[] = []
  for (const key of keys) {
    if (ignoreKeys.has(key)) continue
    if (JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null)) {
      changed.push(key)
    }
  }
  return changed.sort()
}

export function computeOntologyDiff(
  fromDraft: OntologyDraft,
  toDraft: OntologyDraft,
  fromLabel: string,
  toLabel: string,
): VersionDiffResult {
  const entries: VersionDiffEntry[] = []

  // 1. Objects + nested Properties
  const fromObjs = new Map(fromDraft.objects.map((o) => [o.id, o]))
  const toObjs = new Map(toDraft.objects.map((o) => [o.id, o]))

  for (const [id, toObj] of toObjs.entries()) {
    const fromObj = fromObjs.get(id)
    if (!fromObj) {
      entries.push({
        entityKind: 'object',
        changeType: 'added',
        entityId: id,
        parentObjectId: null,
        name: toObj.displayName,
        changedFields: [],
        before: null,
        after: toObj as unknown as Record<string, unknown>,
      })
      continue
    }

    const changed = diffObjectFields(
      fromObj as unknown as Record<string, unknown>,
      toObj as unknown as Record<string, unknown>,
    )
    if (changed.length > 0) {
      entries.push({
        entityKind: 'object',
        changeType: 'modified',
        entityId: id,
        parentObjectId: null,
        name: toObj.displayName,
        changedFields: changed,
        before: fromObj as unknown as Record<string, unknown>,
        after: toObj as unknown as Record<string, unknown>,
      })
    }

    // Nested Properties diff
    const fromProps = new Map(fromObj.properties.map((p) => [p.id, p]))
    const toProps = new Map(toObj.properties.map((p) => [p.id, p]))
    for (const [pid, toProp] of toProps.entries()) {
      const fromProp = fromProps.get(pid)
      if (!fromProp) {
        entries.push({
          entityKind: 'property',
          changeType: 'added',
          entityId: pid,
          parentObjectId: id,
          name: `${toObj.displayName}.${toProp.displayName}`,
          changedFields: [],
          before: null,
          after: toProp as unknown as Record<string, unknown>,
        })
      } else {
        const pChanged = diffObjectFields(
          fromProp as unknown as Record<string, unknown>,
          toProp as unknown as Record<string, unknown>,
          new Set(),
        )
        if (pChanged.length > 0) {
          entries.push({
            entityKind: 'property',
            changeType: 'modified',
            entityId: pid,
            parentObjectId: id,
            name: `${toObj.displayName}.${toProp.displayName}`,
            changedFields: pChanged,
            before: fromProp as unknown as Record<string, unknown>,
            after: toProp as unknown as Record<string, unknown>,
          })
        }
      }
    }
    for (const [pid, fromProp] of fromProps.entries()) {
      if (!toProps.has(pid)) {
        entries.push({
          entityKind: 'property',
          changeType: 'removed',
          entityId: pid,
          parentObjectId: id,
          name: `${fromObj.displayName}.${fromProp.displayName}`,
          changedFields: [],
          before: fromProp as unknown as Record<string, unknown>,
          after: null,
        })
      }
    }
  }

  for (const [id, fromObj] of fromObjs.entries()) {
    if (!toObjs.has(id)) {
      entries.push({
        entityKind: 'object',
        changeType: 'removed',
        entityId: id,
        parentObjectId: null,
        name: fromObj.displayName,
        changedFields: [],
        before: fromObj as unknown as Record<string, unknown>,
        after: null,
      })
    }
  }

  // Generic helper for Links, Metrics, BusinessFilters
  const diffCollection = <T extends { id: string; displayName: string }>(
    entityKind: 'link' | 'metric' | 'businessFilter',
    fromList: T[],
    toList: T[],
  ) => {
    const fMap = new Map(fromList.map((i) => [i.id, i]))
    const tMap = new Map(toList.map((i) => [i.id, i]))
    for (const [id, item] of tMap.entries()) {
      const prev = fMap.get(id)
      if (!prev) {
        entries.push({
          entityKind,
          changeType: 'added',
          entityId: id,
          parentObjectId: null,
          name: item.displayName,
          changedFields: [],
          before: null,
          after: item as unknown as Record<string, unknown>,
        })
      } else {
        const changed = diffObjectFields(
          prev as unknown as Record<string, unknown>,
          item as unknown as Record<string, unknown>,
          new Set(),
        )
        if (changed.length > 0) {
          entries.push({
            entityKind,
            changeType: 'modified',
            entityId: id,
            parentObjectId: null,
            name: item.displayName,
            changedFields: changed,
            before: prev as unknown as Record<string, unknown>,
            after: item as unknown as Record<string, unknown>,
          })
        }
      }
    }
    for (const [id, prev] of fMap.entries()) {
      if (!tMap.has(id)) {
        entries.push({
          entityKind,
          changeType: 'removed',
          entityId: id,
          parentObjectId: null,
          name: prev.displayName,
          changedFields: [],
          before: prev as unknown as Record<string, unknown>,
          after: null,
        })
      }
    }
  }

  diffCollection('link', fromDraft.links, toDraft.links)
  diffCollection('metric', fromDraft.metrics, toDraft.metrics)
  diffCollection('businessFilter', fromDraft.businessFilters, toDraft.businessFilters)

  return {
    fromLabel,
    toLabel,
    summary: {
      added: entries.filter((e) => e.changeType === 'added').length,
      modified: entries.filter((e) => e.changeType === 'modified').length,
      removed: entries.filter((e) => e.changeType === 'removed').length,
    },
    entries,
  }
}
