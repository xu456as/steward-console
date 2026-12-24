import { z } from 'zod'

export const enumValueDescriptionSchema = z.object({
  value: z.string().trim().min(1),
  description: z.string().default(''),
})
export type EnumValueDescription = z.infer<typeof enumValueDescriptionSchema>

export const propertyBindingSchema = z.object({
  mode: z.enum(['column', 'expression']).default('column'),
  tableFqn: z.string().default(''),
  columnName: z.string().default(''),
  sqlExpression: z.string().default(''),
})
export type PropertyBinding = z.infer<typeof propertyBindingSchema>

export const propertySpecSchema = z.object({
  id: z.string().min(1),
  apiName: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  dataType: z.string().trim().min(1).default('STRING'),
  description: z.string().default(''),
  isPrimaryKey: z.boolean().default(false),
  isTitle: z.boolean().default(false),
  synonyms: z.array(z.string()).default([]),
  enumDescriptions: z.array(enumValueDescriptionSchema).default([]),
  binding: propertyBindingSchema.nullable().default(null),
})
export type PropertySpec = z.infer<typeof propertySpecSchema>

export const extensionTableJoinSchema = z.object({
  id: z.string().min(1),
  tableFqn: z.string().trim().min(1),
  alias: z.string().default(''),
  joinType: z.enum(['LEFT', 'INNER']).default('LEFT'),
  primaryColumn: z.string().trim().min(1),
  extensionColumn: z.string().trim().min(1),
})
export type ExtensionTableJoin = z.infer<typeof extensionTableJoinSchema>

export const objectTypeBindingSchema = z.object({
  primaryTableFqn: z.string().default(''),
  rowFilterSql: z.string().default(''),
  extensionTables: z.array(extensionTableJoinSchema).default([]),
})
export type ObjectTypeBinding = z.infer<typeof objectTypeBindingSchema>

export const canvasPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
})
export type CanvasPosition = z.infer<typeof canvasPositionSchema>

export const objectTypeSpecSchema = z.object({
  id: z.string().min(1),
  apiName: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  description: z.string().default(''),
  synonyms: z.array(z.string()).default([]),
  properties: z.array(propertySpecSchema).default([]),
  binding: objectTypeBindingSchema.nullable().default(null),
  position: canvasPositionSchema.optional(),
})
export type ObjectTypeSpec = z.infer<typeof objectTypeSpecSchema>

export const linkCardinalitySchema = z.enum(['1:1', '1:N', 'M:N'])
export type LinkCardinality = z.infer<typeof linkCardinalitySchema>

export const linkDirectionSchema = z.enum(['directed', 'bidirectional'])
export type LinkDirection = z.infer<typeof linkDirectionSchema>

export const linkJoinColumnPairSchema = z.object({
  sourceColumn: z.string().trim().min(1),
  targetColumn: z.string().trim().min(1),
})
export type LinkJoinColumnPair = z.infer<typeof linkJoinColumnPairSchema>

export const linkTypeBindingSchema = z.object({
  mode: z.enum(['foreign_key', 'bridge_table']).default('foreign_key'),
  joinColumns: z.array(linkJoinColumnPairSchema).default([]),
  bridgeTableFqn: z.string().default(''),
  sourceKeyColumn: z.string().default(''),
  bridgeSourceColumn: z.string().default(''),
  bridgeTargetColumn: z.string().default(''),
  targetKeyColumn: z.string().default(''),
})
export type LinkTypeBinding = z.infer<typeof linkTypeBindingSchema>

export const linkTypeSpecSchema = z.object({
  id: z.string().min(1),
  apiName: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  sourceObjectId: z.string().min(1),
  targetObjectId: z.string().min(1),
  direction: linkDirectionSchema.default('directed'),
  cardinality: linkCardinalitySchema.default('1:N'),
  description: z.string().default(''),
  binding: linkTypeBindingSchema.nullable().default(null),
})
export type LinkTypeSpec = z.infer<typeof linkTypeSpecSchema>

export const metricSpecSchema = z.object({
  id: z.string().min(1),
  apiName: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  description: z.string().default(''),
  unit: z.string().default(''),
  granularity: z.string().default(''),
  sqlExpression: z.string().default(''),
  objectTypeId: z.string().nullable().default(null),
  sourceTableFqns: z.array(z.string()).default([]),
  sourceColumnFqns: z.array(z.string()).default([]),
})
export type MetricSpec = z.infer<typeof metricSpecSchema>

export const businessFilterSpecSchema = z.object({
  id: z.string().min(1),
  apiName: z.string().trim().min(1),
  displayName: z.string().trim().min(1),
  objectTypeId: z.string().min(1),
  description: z.string().default(''),
  whereSql: z.string().default(''),
  sourceTableFqns: z.array(z.string()).default([]),
  sourceColumnFqns: z.array(z.string()).default([]),
})
export type BusinessFilterSpec = z.infer<typeof businessFilterSpecSchema>

export const ontologyDraftSchema = z.object({
  objects: z.array(objectTypeSpecSchema).default([]),
  links: z.array(linkTypeSpecSchema).default([]),
  metrics: z.array(metricSpecSchema).default([]),
  businessFilters: z.array(businessFilterSpecSchema).default([]),
})
export type OntologyDraft = z.infer<typeof ontologyDraftSchema>

export const workspaceSkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Skill name is required'),
  description: z.string().default(''),
  content: z.string().trim().min(1, 'Skill content is required'),
  enabled: z.boolean().default(true),
  sourceFilename: z.string().nullable().default(null),
  updatedAt: z.string().default(''),
})
export type WorkspaceSkill = z.infer<typeof workspaceSkillSchema>

export const saveWorkspaceSkillsInputSchema = z.object({
  skills: z.array(workspaceSkillSchema),
})
export type SaveWorkspaceSkillsInput = z.infer<typeof saveWorkspaceSkillsInputSchema>

export const createWorkspaceInputSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required'),
  description: z.string().default(''),
  primaryDomainFqn: z.string().nullable().optional(),
})
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInputSchema>

export const updateWorkspaceInputSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  primaryDomainFqn: z.string().nullable().optional(),
  selectedTables: z.array(z.string()).optional(),
  skills: z.array(workspaceSkillSchema).optional(),
})
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceInputSchema>

export const ontologyWorkspaceSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  primaryDomainFqn: z.string().nullable(),
  selectedTablesCount: z.number().int().nonnegative(),
  skillsCount: z.number().int().nonnegative().default(0),
  enabledSkillsCount: z.number().int().nonnegative().default(0),
  objectCount: z.number().int().nonnegative(),
  linkCount: z.number().int().nonnegative(),
  metricCount: z.number().int().nonnegative(),
  filterCount: z.number().int().nonnegative(),
  activeVersionId: z.string().nullable(),
  activeVersionNumber: z.number().int().positive().nullable(),
  pendingProposalCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type OntologyWorkspaceSummary = z.infer<typeof ontologyWorkspaceSummarySchema>

export const ontologyWorkspaceDetailSchema = ontologyWorkspaceSummarySchema.extend({
  selectedTables: z.array(z.string()),
  skills: z.array(workspaceSkillSchema).default([]),
  draft: ontologyDraftSchema,
})
export type OntologyWorkspaceDetail = z.infer<typeof ontologyWorkspaceDetailSchema>

export function createEmptyDraft(): OntologyDraft {
  return {
    objects: [],
    links: [],
    metrics: [],
    businessFilters: [],
  }
}

export interface ParsedSkillMarkdown {
  name: string
  description: string
  content: string
  sourceFilename: string | null
}

/**
 * Parses an imported Markdown / SKILL.md file, extracting optional YAML frontmatter
 * (`name`, `description`) or falling back to the first H1 heading / filename.
 */
export function parseSkillMarkdown(
  rawMarkdown: string,
  filename?: string | null,
): ParsedSkillMarkdown {
  const normalized = rawMarkdown.replace(/\r\n/g, '\n').trim()
  let frontmatterName = ''
  let frontmatterDesc = ''
  let body = normalized

  const fmMatch = normalized.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n([\s\S]*))?$/)
  if (fmMatch) {
    const fmLines = fmMatch[1].split('\n')
    for (const line of fmLines) {
      const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
      if (!m) continue
      const key = m[1].toLowerCase()
      const val = m[2].trim().replace(/^['"]|['"]$/g, '')
      if (key === 'name' && val) frontmatterName = val
      if (key === 'description' && val) frontmatterDesc = val
    }
    const afterFm = (fmMatch[2] ?? '').trim()
    body = afterFm || normalized
  }

  const h1Match = body.match(/^#\s+(.+)$/m)
  const headingName = h1Match?.[1]?.trim() ?? ''

  const cleanFilename = filename?.trim() || null
  const stem = cleanFilename
    ? cleanFilename.replace(/\.(md|markdown|txt)$/i, '').trim()
    : ''
  const filenameFallback = stem && stem.toLowerCase() !== 'skill' ? stem : ''

  const name = frontmatterName || headingName || filenameFallback || 'Imported Modeling Skill'

  return {
    name,
    description: frontmatterDesc,
    content: body,
    sourceFilename: cleanFilename,
  }
}
