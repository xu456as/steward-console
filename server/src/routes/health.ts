import type { FastifyInstance } from 'fastify'
import { healthCheckResponseSchema, type HealthCheckResponse } from '@shared'
import type { ServerConfig } from '../config.js'
import type { DatabaseAdapter } from '../db/adapter.js'

export interface HealthRouteDeps {
  db: DatabaseAdapter
  config: ServerConfig
  startedAtMs: number
}

export function registerHealthRoutes(app: FastifyInstance, deps: HealthRouteDeps): void {
  app.get('/api/health', async (_request, reply) => {
    const dbHealth = await deps.db.healthCheck()
    const payload: HealthCheckResponse = healthCheckResponseSchema.parse({
      status: dbHealth.connected ? 'ok' : 'error',
      service: 'steward-console-api',
      version: deps.config.serviceVersion,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.max(0, Math.round((Date.now() - deps.startedAtMs) / 1000)),
      database: dbHealth,
    })

    return reply.status(dbHealth.connected ? 200 : 503).send(payload)
  })
}
