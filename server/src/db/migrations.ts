import type { DatabaseAdapter } from './adapter.js'

export interface Migration {
  version: number
  name: string
  statements: string[]
}

/**
 * Standard SQL DDL migrations compatible with both SQLite and PostgreSQL.
 */
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: '001_initial_studio_schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS studio_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS ontology_workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        primary_domain_fqn TEXT,
        selected_tables_json TEXT NOT NULL DEFAULT '[]',
        draft_json TEXT NOT NULL,
        pending_proposal_json TEXT,
        active_version_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS ontology_versions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        release_notes TEXT NOT NULL DEFAULT '',
        operator_name TEXT NOT NULL DEFAULT 'Data Steward',
        snapshot_json TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
        sync_details_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (workspace_id) REFERENCES ontology_workspaces(id) ON DELETE CASCADE,
        UNIQUE (workspace_id, version_number)
      )`,
      `CREATE TABLE IF NOT EXISTS copilot_sessions (
        workspace_id TEXT PRIMARY KEY,
        messages_json TEXT NOT NULL DEFAULT '[]',
        clusters_json TEXT,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (workspace_id) REFERENCES ontology_workspaces(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS sandbox_runs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        question TEXT NOT NULL,
        trace_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (workspace_id) REFERENCES ontology_workspaces(id) ON DELETE CASCADE
      )`,
    ],
  },
  {
    version: 2,
    name: '002_workspace_skills',
    statements: [
      `ALTER TABLE ontology_workspaces ADD COLUMN skills_json TEXT NOT NULL DEFAULT '[]'`,
    ],
  },
]

export async function runMigrations(db: DatabaseAdapter): Promise<number> {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`,
  )

  const appliedRows = await db.query<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC',
  )
  const applied = new Set(appliedRows.map((row) => Number(row.version)))

  let latestVersion = appliedRows.length > 0 ? Number(appliedRows[appliedRows.length - 1].version) : 0

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue
    }
    await db.transaction(async (tx) => {
      for (const stmt of migration.statements) {
        await tx.execute(stmt)
      }
      await tx.execute(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)',
        [migration.version, migration.name, new Date().toISOString()],
      )
    })
    latestVersion = migration.version
  }

  return latestVersion
}
