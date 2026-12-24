import type { FastifyInstance } from 'fastify'
import {
  catalogTableDetailSchema,
  catalogTablesResponseSchema,
  catalogTreeResponseSchema,
  openMetadataConfigResponseSchema,
  openMetadataTestResultSchema,
  saveOpenMetadataConfigInputSchema,
} from '@shared'
import type { OpenMetadataSettingsService } from '../services/openmetadataSettings.js'
import { OpenMetadataHttpError } from '../services/openmetadataClient.js'

function mapOmError(error: unknown): never {
  if (error instanceof OpenMetadataHttpError) {
    const status = error.status === 404 ? 404 : error.status === 401 || error.status === 403 ? 502 : 502
    const wrapped = new Error(error.message) as Error & { statusCode?: number }
    wrapped.statusCode = status
    throw wrapped
  }
  throw error
}

export function registerOpenMetadataRoutes(
  app: FastifyInstance,
  omSettings: OpenMetadataSettingsService,
): void {
  app.get('/api/openmetadata/config', async () => {
    const cfg = await omSettings.getPublicConfig()
    return openMetadataConfigResponseSchema.parse(cfg)
  })

  app.put('/api/openmetadata/config', async (request, reply) => {
    const parsed = saveOpenMetadataConfigInputSchema.parse(request.body)
    try {
      const saved = await omSettings.saveConfig(parsed)
      return openMetadataConfigResponseSchema.parse(saved)
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : 'Invalid OpenMetadata configuration.',
      })
    }
  })

  app.post('/api/openmetadata/test', async (request) => {
    const body = request.body as Record<string, unknown> | undefined
    const override =
      body && typeof body.baseUrl === 'string' && body.baseUrl.trim()
        ? saveOpenMetadataConfigInputSchema.parse(body)
        : undefined
    const result = await omSettings.testAndBootstrap(override)
    return openMetadataTestResultSchema.parse(result)
  })

  app.get('/api/openmetadata/catalog/tree', async () => {
    try {
      const client = await omSettings.getClient()
      const [domains, services] = await Promise.all([
        client.listDomains(),
        client.listHierarchy(),
      ])
      return catalogTreeResponseSchema.parse({ domains, services })
    } catch (error) {
      mapOmError(error)
    }
  })

  app.get('/api/openmetadata/catalog/tables', async (request) => {
    const query = request.query as Record<string, string | undefined>
    try {
      const client = await omSettings.getClient()
      const limit = query.limit ? Number.parseInt(query.limit, 10) : 50
      const res = await client.listTables({
        q: query.q,
        domain: query.domain,
        service: query.service,
        database: query.database,
        schema: query.schema,
        limit: Number.isFinite(limit) ? limit : 50,
        after: query.after,
      })
      return catalogTablesResponseSchema.parse(res)
    } catch (error) {
      mapOmError(error)
    }
  })

  app.get('/api/openmetadata/catalog/tables/:fqn', async (request) => {
    const { fqn } = request.params as { fqn: string }
    try {
      const client = await omSettings.getClient()
      const detail = await client.getTableDetail(decodeURIComponent(fqn))
      return catalogTableDetailSchema.parse(detail)
    } catch (error) {
      mapOmError(error)
    }
  })
}
