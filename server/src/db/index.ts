import type { ServerConfig } from '../config.js'
import type { DatabaseAdapter } from './adapter.js'
import { runMigrations } from './migrations.js'
import { PostgresAdapter } from './postgres.js'
import { SqliteAdapter } from './sqlite.js'

export type { DatabaseAdapter, SqlExecutor, SqlParam } from './adapter.js'
export { runMigrations, MIGRATIONS } from './migrations.js'
export { SqliteAdapter } from './sqlite.js'
export { PostgresAdapter } from './postgres.js'

export async function createDatabase(config: Pick<ServerConfig, 'databaseUrl' | 'sqlitePath'>): Promise<DatabaseAdapter> {
  const url = config.databaseUrl
  const db: DatabaseAdapter =
    url && (url.startsWith('postgres://') || url.startsWith('postgresql://'))
      ? new PostgresAdapter(url)
      : new SqliteAdapter(config.sqlitePath)

  await runMigrations(db)
  return db
}
