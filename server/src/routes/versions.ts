import type { FastifyInstance } from 'fastify'
import {
  createVersionInputSchema,
  ontologyVersionRecordSchema,
  prePublishValidationReportSchema,
  versionDiffResultSchema,
} from '@shared'
import type { ValidationAndVersionService } from '../services/validationAndVersionService.js'
import type { OpenMetadataPublisherService } from '../services/openmetadataPublisher.js'

export function registerVersionRoutes(
  app: FastifyInstance,
  versionService: ValidationAndVersionService,
  publisherService: OpenMetadataPublisherService,
): void {
  app.get('/api/workspaces/:workspaceId/validation', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const report = await versionService.validatePrePublish(workspaceId)
    return prePublishValidationReportSchema.parse(report)
  })

  app.get('/api/workspaces/:workspaceId/versions', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const list = await versionService.listVersions(workspaceId)
    return list.map((v) => ontologyVersionRecordSchema.parse(v))
  })

  app.post('/api/workspaces/:workspaceId/versions', async (request, reply) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const input = createVersionInputSchema.parse(request.body ?? {})
    const { version, validation } = await versionService.createVersionSnapshot(workspaceId, input)
    let finalVersion = version
    if (input.syncToOpenMetadata) {
      finalVersion = await publisherService.syncVersion(workspaceId, version.id, { setActive: true })
    }
    return reply.status(201).send({
      version: ontologyVersionRecordSchema.parse(finalVersion),
      validation: prePublishValidationReportSchema.parse(validation),
    })
  })

  app.post('/api/workspaces/:workspaceId/versions/:versionId/sync', async (request) => {
    const { workspaceId, versionId } = request.params as {
      workspaceId: string
      versionId: string
    }
    const synced = await publisherService.syncVersion(workspaceId, versionId)
    return ontologyVersionRecordSchema.parse(synced)
  })

  app.post('/api/workspaces/:workspaceId/versions/:versionId/rollback', async (request) => {
    const { workspaceId, versionId } = request.params as {
      workspaceId: string
      versionId: string
    }
    const rolledBack = await publisherService.rollbackToVersion(workspaceId, versionId)
    return ontologyVersionRecordSchema.parse(rolledBack)
  })

  app.get('/api/workspaces/:workspaceId/versions/diff', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const query = request.query as { from?: string; to?: string }
    const fromRef = query.from || 'active'
    const toRef = query.to || 'draft'
    const diff = await versionService.diffVersions(workspaceId, fromRef, toRef)
    return versionDiffResultSchema.parse(diff)
  })
}
