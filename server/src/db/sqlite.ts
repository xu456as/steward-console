import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { DatabaseHealth } from '@shared'
import type { DatabaseAdapter, SqlExecutor, SqlParam } from './adapter.js'

/**
 * Converts PostgreSQL positional parameters ($1, $2, ...) into SQLite `?` placeholders,
 * expanding repeated parameter references in order.
 */
export function convertPgPlaceholdersToSqlite(
  sql: string,
  params: SqlParam[] = [],
): { sql: string; params: SQLInputValue[] } {
  const mappedParams: SQLInputValue[] = []
  const convertedSql = sql.replace(/\$(\d+)/g, (_match, rawIndex: string) => {
    const idx = Number.parseInt(rawIndex, 10) - 1
    if (idx < 0 || idx >= params.length) {
      throw new Error(`SQL parameter $${rawIndex} is out of bounds (${params.length} provided).`)
    }
    const val = params[idx]
    mappedParams.push(typeof val === 'boolean' ? (val ? 1 : 0) : val)
    return '?'
  })

  if (mappedParams.length === 0 && params.length > 0 && sql.includes('?')) {
    return {
      sql,
      params: params.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v)),
    }
  }

  return { sql: convertedSql, params: mappedParams }
}

export class SqliteAdapter implements DatabaseAdapter {
  readonly dialect = 'sqlite' as const
  private readonly db: DatabaseSync
  private closed = false

  constructor(sqlitePath: string) {
    if (sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(sqlitePath), { recursive: true })
    }
    this.db = new DatabaseSync(sqlitePath)
    this.db.exec('PRAGMA foreign_keys = ON')
    if (sqlitePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL')
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('SQLite database connection is closed.')
    }
  }

  async query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T[]> {
    this.assertOpen()
    const compiled = convertPgPlaceholdersToSqlite(sql, params)
    const stmt = this.db.prepare(compiled.sql)
    return stmt.all(...compiled.params) as unknown as T[]
  }

  async queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: SqlParam[] = [],
  ): Promise<T | null> {
    this.assertOpen()
    const compiled = convertPgPlaceholdersToSqlite(sql, params)
    const stmt = this.db.prepare(compiled.sql)
    const row = stmt.get(...compiled.params) as unknown as T | undefined
    return row ?? null
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ changes: number }> {
    this.assertOpen()
    const compiled = convertPgPlaceholdersToSqlite(sql, params)
    if (compiled.params.length === 0 && !compiled.sql.includes('?')) {
      const stmt = this.db.prepare(compiled.sql)
      const result = stmt.run()
      return { changes: Number(result.changes ?? 0) }
    }
    const stmt = this.db.prepare(compiled.sql)
    const result = stmt.run(...compiled.params)
    return { changes: Number(result.changes ?? 0) }
  }

  async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    this.assertOpen()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = await fn(this)
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async healthCheck(): Promise<DatabaseHealth> {
    const start = performance.now()
    try {
      this.assertOpen()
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
    if (!this.closed) {
      this.closed = true
      this.db.close()
    }
  }
}
