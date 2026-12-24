import { z } from 'zod'
import { catalogTableDetailSchema } from './openmetadata.js'

export const driftSeveritySchema = z.enum(['error', 'warning'])
export type DriftSeverity = z.infer<typeof driftSeveritySchema>

export const driftCodeSchema = z.enum([
  'MISSING_TABLE',
  'MISSING_COLUMN',
  'INCOMPATIBLE_TYPE',
  'UNBOUND_ENTITY',
])
export type DriftCode = z.infer<typeof driftCodeSchema>

export const driftEntityKindSchema = z.enum([
  'selectedTable',
  'object',
  'property',
  'link',
  'metric',
  'businessFilter',
])
export type DriftEntityKind = z.infer<typeof driftEntityKindSchema>

export const driftIssueSchema = z.object({
  id: z.string(),
  entityKind: driftEntityKindSchema,
  entityId: z.string(),
  entityName: z.string(),
  parentObjectId: z.string().optional(),
  tableFqn: z.string().optional(),
  columnName: z.string().optional(),
  code: driftCodeSchema,
  severity: driftSeveritySchema,
  message: z.string(),
})
export type DriftIssue = z.infer<typeof driftIssueSchema>

export const schemaDriftReportSchema = z.object({
  workspaceId: z.string(),
  checkedAt: z.string(),
  openMetadataConnected: z.boolean(),
  connectionError: z.string().optional(),
  totalErrors: z.number().int().nonnegative(),
  totalWarnings: z.number().int().nonnegative(),
  issues: z.array(driftIssueSchema),
  tableSchemas: z.record(z.string(), catalogTableDetailSchema),
})
export type SchemaDriftReport = z.infer<typeof schemaDriftReportSchema>
