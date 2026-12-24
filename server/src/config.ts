import path from 'node:path'

export interface ServerConfig {
  host: string
  port: number
  databaseUrl: string | null
  sqlitePath: string
  secretKey: string
  serviceVersion: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const portRaw = env.PORT ?? env.API_PORT ?? '3001'
  const port = Number.parseInt(portRaw, 10)

  const databaseUrl = env.DATABASE_URL?.trim() || null
  const sqlitePath =
    env.SQLITE_PATH?.trim() || path.resolve(process.cwd(), 'data', 'steward-console.sqlite')

  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    databaseUrl,
    sqlitePath,
    secretKey: env.STUDIO_SECRET_KEY?.trim() || 'steward-console-local-dev-secret-key-32bytes',
    serviceVersion: env.npm_package_version || '0.2.0',
  }
}
