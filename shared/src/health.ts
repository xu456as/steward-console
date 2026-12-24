import { z } from 'zod'

export const databaseDialectSchema = z.enum(['sqlite', 'postgres'])
export type DatabaseDialect = z.infer<typeof databaseDialectSchema>

export const healthStatusSchema = z.enum(['ok', 'degraded', 'error'])
export type HealthStatus = z.infer<typeof healthStatusSchema>

export const databaseHealthSchema = z.object({
  connected: z.boolean(),
  dialect: databaseDialectSchema,
  latencyMs: z.number().nonnegative(),
  schemaVersion: z.number().int().nonnegative(),
  error: z.string().optional(),
})
export type DatabaseHealth = z.infer<typeof databaseHealthSchema>

export const healthCheckResponseSchema = z.object({
  status: healthStatusSchema,
  service: z.string(),
  version: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  database: databaseHealthSchema,
})
export type HealthCheckResponse = z.infer<typeof healthCheckResponseSchema>
