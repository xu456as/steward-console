import { Pool } from 'pg'
import type { DatabaseHealth } from '@shared'
import type { DatabaseAdapter, SqlExecutor, SqlParam } from './adapter.js'

export class PostgresAdapter implements DatabaseAdapter {
  readonly dialect = 'postgres' as const
  private readonly pool: Pool

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString })
  }

  async query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T[]> {
    const result = await this.pool.query(sql, params)
    return result.rows as T[]
  }

  async queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params)
    return rows[0] ?? null
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ changes: number }> {
    const result = await this.pool.query(sql, params)
    return { changes: result.rowCount ?? 0 }
  }

  async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    const executor: SqlExecutor = {
      async query<R extends Record<string, unknown> = Record<string, unknown>>(
        sql: string,
        params: SqlParam[] = [],
      ) {
        const res = await client.query(sql, params)
        return res.rows as R[]
      },
      async queryOne<R extends Record<string, unknown> = Record<string, unknown>>(
        sql: string,
        params: SqlParam[] = [],
      ) {
        const res = await client.query(sql, params)
        return (res.rows[0] as R | undefined) ?? null
      },
      async execute(sql: string, params: SqlParam[] = []) {
        const res = await client.query(sql, params)
        return { changes: res.rowCount ?? 0 }
      },
    }
    try {
      await client.query('BEGIN')
      const result = await fn(executor)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async healthCheck(): Promise<DatabaseHealth> {
    const start = performance.now()
    try {
      await this.queryOne('SELECT 1 AS ok')
      const versionRow = await this.queryOne<{ version: number }>(
        'SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations',
      )
      return {
        connected: true,
        dialect: this.dialect,
        latencyMs: Math.max(0, Math.round((performance.now() - start) * 100) / 100),
        schemaVersion: Number(versionRow?.version ?? 0),
      }
    } catch (error) {
      return {
        connected: false,
        dialect: this.dialect,
        latencyMs: Math.max(0, Math.round((performance.now() - start) * 100) / 100),
        schemaVersion: 0,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
