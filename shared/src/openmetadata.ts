import { z } from 'zod'

export const customPropertyBootstrapItemSchema = z.object({
  entityType: z.enum(['glossary', 'glossaryTerm', 'metric', 'table']),
  propertyName: z.string(),
  propertyType: z.string(),
  status: z.enum(['existing', 'created', 'failed']),
  message: z.string().optional(),
})
export type CustomPropertyBootstrapItem = z.infer<typeof customPropertyBootstrapItemSchema>

export const openMetadataTestResultSchema = z.object({
  ok: z.boolean(),
  serverVersion: z.string().optional(),
  readAccess: z.boolean(),
  writeAccess: z.boolean(),
  message: z.string(),
  checkedAt: z.string(),
  customProperties: z.array(customPropertyBootstrapItemSchema),
})
export type OpenMetadataTestResult = z.infer<typeof openMetadataTestResultSchema>

export const openMetadataConfigResponseSchema = z.object({
  configured: z.boolean(),
  baseUrl: z.string(),
  hasToken: z.boolean(),
  maskedToken: z.string(),
  lastTestedAt: z.string().nullable(),
  lastTestResult: openMetadataTestResultSchema.nullable(),
  updatedAt: z.string().nullable(),
})
export type OpenMetadataConfigResponse = z.infer<typeof openMetadataConfigResponseSchema>

export const saveOpenMetadataConfigInputSchema = z.object({
  baseUrl: z.string().trim().min(1, 'OpenMetadata server URL is required'),
  botToken: z.string().optional(),
})
export type SaveOpenMetadataConfigInput = z.infer<typeof saveOpenMetadataConfigInputSchema>

export const catalogTagLabelSchema = z.object({
  tagFQN: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  source: z.enum(['Classification', 'Glossary']).default('Classification'),
  labelType: z.string().optional(),
  state: z.string().optional(),
})
export type CatalogTagLabel = z.infer<typeof catalogTagLabelSchema>

export const catalogDomainNodeSchema: z.ZodType<CatalogDomainNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    fullyQualifiedName: z.string(),
    description: z.string().default(''),
    domainType: z.string().default('Aggregate'),
    children: z.array(catalogDomainNodeSchema).default([]),
  }),
)

export interface CatalogDomainNode {
  id: string
  name: string
  fullyQualifiedName: string
  description: string
  domainType: string
  children: CatalogDomainNode[]
}

export const catalogSchemaNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  fullyQualifiedName: z.string(),
  databaseFqn: z.string(),
  serviceName: z.string(),
})
export type CatalogSchemaNode = z.infer<typeof catalogSchemaNodeSchema>

export const catalogDatabaseNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  fullyQualifiedName: z.string(),
  serviceName: z.string(),
  schemas: z.array(catalogSchemaNodeSchema).default([]),
})
export type CatalogDatabaseNode = z.infer<typeof catalogDatabaseNodeSchema>

export const catalogServiceNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  fullyQualifiedName: z.string(),
  serviceType: z.string(),
  databases: z.array(catalogDatabaseNodeSchema).default([]),
})
export type CatalogServiceNode = z.infer<typeof catalogServiceNodeSchema>

export const catalogTreeResponseSchema = z.object({
  domains: z.array(catalogDomainNodeSchema),
  services: z.array(catalogServiceNodeSchema),
})
export type CatalogTreeResponse = z.infer<typeof catalogTreeResponseSchema>

export const catalogTableSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  fullyQualifiedName: z.string(),
  tableType: z.enum(['Table', 'View']).default('Table'),
  domainFqn: z.string().nullable().default(null),
  domainName: z.string().nullable().default(null),
  serviceName: z.string(),
  databaseName: z.string(),
  schemaName: z.string(),
  description: z.string().default(''),
  columnCount: z.number().int().nonnegative(),
  tags: z.array(catalogTagLabelSchema).default([]),
  updatedAt: z.string().optional(),
})
export type CatalogTableSummary = z.infer<typeof catalogTableSummarySchema>

export const catalogColumnDetailSchema = z.object({
  name: z.string(),
  fullyQualifiedName: z.string().optional(),
  dataType: z.string(),
  dataTypeDisplay: z.string().optional(),
  description: z.string().default(''),
  isPrimaryKey: z.boolean().default(false),
  isForeignKey: z.boolean().default(false),
  foreignKeyTarget: z.string().nullable().default(null),
  tags: z.array(catalogTagLabelSchema).default([]),
  isPiiSensitive: z.boolean().default(false),
  piiRedactedReason: z.string().nullable().default(null),
  sampleValues: z.array(z.string()).default([]),
  distinctCount: z.number().int().nonnegative().nullable().default(null),
})
export type CatalogColumnDetail = z.infer<typeof catalogColumnDetailSchema>

export const catalogLineageEdgeSchema = z.object({
  fromEntityFqn: z.string(),
  fromEntityName: z.string(),
  toEntityFqn: z.string(),
  toEntityName: z.string(),
  sqlQuery: z.string().nullable().default(null),
  columnMappings: z
    .array(
      z.object({
        fromColumns: z.array(z.string()),
        toColumn: z.string(),
      }),
    )
    .default([]),
})
export type CatalogLineageEdge = z.infer<typeof catalogLineageEdgeSchema>

export const catalogTableDetailSchema = catalogTableSummarySchema.extend({
  columns: z.array(catalogColumnDetailSchema),
  upstreamLineage: z.array(catalogLineageEdgeSchema).default([]),
  downstreamLineage: z.array(catalogLineageEdgeSchema).default([]),
  sampleRowCount: z.number().int().nonnegative().default(0),
  piiMaskedColumnCount: z.number().int().nonnegative().default(0),
})
export type CatalogTableDetail = z.infer<typeof catalogTableDetailSchema>

export const catalogTablesResponseSchema = z.object({
  items: z.array(catalogTableSummarySchema),
  total: z.number().int().nonnegative(),
  paging: z.object({
    after: z.string().nullable().default(null),
    before: z.string().nullable().default(null),
    limit: z.number().int().positive(),
  }),
})
export type CatalogTablesResponse = z.infer<typeof catalogTablesResponseSchema>
