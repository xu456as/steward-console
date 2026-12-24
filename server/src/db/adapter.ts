import type { DatabaseDialect, DatabaseHealth } from '@shared'

export type SqlParam = string | number | boolean | null

export interface SqlExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<T[]>
  queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: SqlParam[],
  ): Promise<T | null>
  execute(sql: string, params?: SqlParam[]): Promise<{ changes: number }>
}

export interface DatabaseAdapter extends SqlExecutor {
  readonly dialect: DatabaseDialect
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>
  healthCheck(): Promise<DatabaseHealth>
  close(): Promise<void>
}
