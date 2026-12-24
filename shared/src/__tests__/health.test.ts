import { describe, expect, it } from 'vitest'
import { healthCheckResponseSchema } from '../health.js'

describe('shared health schema', () => {
  it('validates a healthy response payload', () => {
    const parsed = healthCheckResponseSchema.parse({
      status: 'ok',
      service: 'steward-console-api',
      version: '0.2.0',
      timestamp: '2026-12-22T09:00:00.000Z',
      uptimeSeconds: 42,
      database: {
        connected: true,
        dialect: 'sqlite',
        latencyMs: 0.4,
        schemaVersion: 1,
      },
    })

    expect(parsed.status).toBe('ok')
    expect(parsed.database.dialect).toBe('sqlite')
    expect(parsed.database.schemaVersion).toBe(1)
  })

  it('rejects unsupported database dialects', () => {
    expect(() =>
      healthCheckResponseSchema.parse({
        status: 'ok',
        service: 'steward-console-api',
        version: '0.2.0',
        timestamp: '2026-12-22T09:00:00.000Z',
        uptimeSeconds: 1,
        database: {
          connected: true,
          dialect: 'mysql',
          latencyMs: 1,
          schemaVersion: 1,
        },
      }),
    ).toThrow()
  })
})
