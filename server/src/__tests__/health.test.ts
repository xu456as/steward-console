import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { healthCheckResponseSchema } from '@shared'
import { buildApp } from '../app.js'
import { createDatabase, SqliteAdapter } from '../db/index.js'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('backend walking skeleton & database migrations', () => {
  it('auto-migrates SQLite and returns live healthy status on /api/health', async () => {
    const db = await createDatabase({ databaseUrl: null, sqlitePath: ':memory:' })
    const app = await buildApp({ db })

    const res = await app.inject({ method: 'GET', url: '/api/health' })
    expect(res.statusCode).toBe(200)

    const body = healthCheckResponseSchema.parse(res.json())
    expect(body.status).toBe('ok')
    expect(body.database.connected).toBe(true)
    expect(body.database.dialect).toBe('sqlite')
    expect(body.database.schemaVersion).toBeGreaterThanOrEqual(1)

    await app.close()
    await db.close()
  })

  it('persists schema and data across restarts on file-backed SQLite idempotently', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steward-console-db-'))
    tempDirs.push(dir)
    const sqlitePath = path.join(dir, 'studio.sqlite')

    const db1 = await createDatabase({ databaseUrl: null, sqlitePath })
    await db1.execute(
      'INSERT INTO studio_settings (key, value_json, updated_at) VALUES ($1, $2, $3)',
      ['test_key', JSON.stringify({ hello: 'world' }), '2026-12-22T09:00:00.000Z'],
    )
    await db1.close()

    // Reopen and verify migration idempotency + persisted row
    const db2 = await createDatabase({ databaseUrl: null, sqlitePath })
    const row = await db2.queryOne<{ value_json: string }>(
      'SELECT value_json FROM studio_settings WHERE key = $1',
      ['test_key'],
    )
    expect(row).not.toBeNull()
    expect(JSON.parse(row!.value_json)).toEqual({ hello: 'world' })
    await db2.close()
  })

  it('returns 503 with actionable error when database is unavailable', async () => {
    const db = new SqliteAdapter(':memory:')
    await db.close()
    const app = await buildApp({ db })

    const res = await app.inject({ method: 'GET', url: '/api/health' })
    expect(res.statusCode).toBe(503)

    const body = healthCheckResponseSchema.parse(res.json())
    expect(body.status).toBe('error')
    expect(body.database.connected).toBe(false)
    expect(body.database.error).toBeTruthy()

    await app.close()
  })
})
