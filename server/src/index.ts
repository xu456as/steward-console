import { loadConfig } from './config.js'
import { createDatabase } from './db/index.js'
import { buildApp } from './app.js'

async function main(): Promise<void> {
  const config = loadConfig()
  const db = await createDatabase(config)
  const app = await buildApp({ db, config, logger: true })

  const shutdown = async () => {
    try {
      await app.close()
    } finally {
      await db.close()
    }
    process.exit(0)
  }

  process.on('SIGINT', () => {
    void shutdown()
  })
  process.on('SIGTERM', () => {
    void shutdown()
  })

  await app.listen({ host: config.host, port: config.port })
  app.log.info(
    `Steward Console API listening on http://${config.host}:${config.port} (db=${db.dialect})`,
  )
}

void main()
