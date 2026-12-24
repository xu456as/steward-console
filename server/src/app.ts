import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import { loadConfig, type ServerConfig } from './config.js'
import type { DatabaseAdapter } from './db/adapter.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerOpenMetadataRoutes } from './routes/openmetadata.js'
import { registerWorkspaceRoutes } from './routes/workspaces.js'
import { registerProposalRoutes } from './routes/proposals.js'
import { registerCopilotRoutes } from './routes/copilot.js'
import { registerVersionRoutes } from './routes/versions.js'
import { registerSandboxRoutes } from './routes/sandbox.js'
import { OpenMetadataSettingsService } from './services/openmetadataSettings.js'
import { OntologyWorkspaceService } from './services/ontologyWorkspaceService.js'
import { SchemaDriftService } from './services/schemaDriftService.js'
import { DataAgentService } from './services/dataAgentService.js'
import { ProposalService } from './services/proposalService.js'
import { CopilotService } from './services/copilotService.js'
import { ValidationAndVersionService } from './services/validationAndVersionService.js'
import { OpenMetadataPublisherService } from './services/openmetadataPublisher.js'
import {
  Nl2SqlSandboxService,
  type ReadOnlySqlExecutor,
} from './services/nl2sqlSandboxService.js'
import type { FetchLike } from './services/openmetadataClient.js'

export interface BuildAppOptions {
  db: DatabaseAdapter
  config?: ServerConfig
  logger?: boolean
  openMetadataFetch?: FetchLike
  dataAgentFetch?: FetchLike
  readOnlySqlExecutor?: ReadOnlySqlExecutor
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig()
  const startedAtMs = Date.now()

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 5 * 1024 * 1024,
  })

  await app.register(cors, {
    origin: true,
    credentials: true,
  })

  app.setErrorHandler((error, _request, reply) => {
    const err = error as Error & { statusCode?: number; issues?: unknown }
    const statusCode =
      typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : err.name === 'ZodError'
          ? 400
          : 500

    reply.status(statusCode).send({
      message: err.message || 'Internal server error',
      ...(err.issues ? { issues: err.issues } : {}),
    })
  })

  const omSettings = new OpenMetadataSettingsService(
    options.db,
    config.secretKey,
    options.openMetadataFetch,
  )
  const workspaceService = new OntologyWorkspaceService(options.db)
  const driftService = new SchemaDriftService(workspaceService, omSettings)
  const dataAgentService = new DataAgentService(
    options.db,
    config.secretKey,
    options.dataAgentFetch,
  )
  const proposalService = new ProposalService(
    options.db,
    workspaceService,
    omSettings,
    dataAgentService,
  )
  const copilotService = new CopilotService(
    options.db,
    workspaceService,
    omSettings,
    dataAgentService,
    proposalService,
  )
  const versionService = new ValidationAndVersionService(
    options.db,
    workspaceService,
    driftService,
    omSettings,
  )
  const publisherService = new OpenMetadataPublisherService(
    workspaceService,
    versionService,
    omSettings,
  )
  const sandboxService = new Nl2SqlSandboxService(
    options.db,
    workspaceService,
    versionService,
    omSettings,
    dataAgentService,
    options.readOnlySqlExecutor,
  )

  registerHealthRoutes(app, {
    db: options.db,
    config,
    startedAtMs,
  })
  registerOpenMetadataRoutes(app, omSettings)
  registerWorkspaceRoutes(app, workspaceService, driftService)
  registerProposalRoutes(app, dataAgentService, proposalService)
  registerCopilotRoutes(app, copilotService)
  registerVersionRoutes(app, versionService, publisherService)
  registerSandboxRoutes(app, sandboxService)

  return app
}
