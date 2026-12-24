import type { FastifyInstance } from 'fastify'
import {
  createWorkspaceInputSchema,
  ontologyDraftSchema,
  ontologyWorkspaceDetailSchema,
  ontologyWorkspaceSummarySchema,
  saveWorkspaceSkillsInputSchema,
  schemaDriftReportSchema,
  updateWorkspaceInputSchema,
} from '@shared'
import type { OntologyWorkspaceService } from '../services/ontologyWorkspaceService.js'
import type { SchemaDriftService } from '../services/schemaDriftService.js'

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  workspaces: OntologyWorkspaceService,
  driftService: SchemaDriftService,
): void {
  app.get('/api/workspaces', async () => {
    const list = await workspaces.listWorkspaces()
    return list.map((item) => ontologyWorkspaceSummarySchema.parse(item))
  })

  app.post('/api/workspaces', async (request, reply) => {
    const input = createWorkspaceInputSchema.parse(request.body)
    const created = await workspaces.createWorkspace(input)
    return reply.status(201).send(ontologyWorkspaceDetailSchema.parse(created))
  })

  app.get('/api/workspaces/:workspaceId', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const detail = await workspaces.getWorkspace(workspaceId)
    return ontologyWorkspaceDetailSchema.parse(detail)
  })

  app.patch('/api/workspaces/:workspaceId', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const input = updateWorkspaceInputSchema.parse(request.body)
    const updated = await workspaces.updateWorkspace(workspaceId, input)
    return ontologyWorkspaceDetailSchema.parse(updated)
  })

  app.delete('/api/workspaces/:workspaceId', async (request, reply) => {
    const { workspaceId } = request.params as { workspaceId: string }
    await workspaces.deleteWorkspace(workspaceId)
    return reply.status(204).send()
  })

  app.put('/api/workspaces/:workspaceId/skills', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const input = saveWorkspaceSkillsInputSchema.parse(request.body)
    const updated = await workspaces.saveSkills(workspaceId, input.skills)
    return ontologyWorkspaceDetailSchema.parse(updated)
  })

  app.put('/api/workspaces/:workspaceId/draft', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const draft = ontologyDraftSchema.parse(request.body)
    const updated = await workspaces.saveDraft(workspaceId, draft)
    return ontologyWorkspaceDetailSchema.parse(updated)
  })

  app.delete('/api/workspaces/:workspaceId/draft/objects/:objectId', async (request) => {
    const { workspaceId, objectId } = request.params as { workspaceId: string; objectId: string }
    const query = request.query as { cascade?: string }
    const cascade = query.cascade === 'true' || query.cascade === '1'
    const updated = await workspaces.deleteObjectType(workspaceId, objectId, { cascade })
    return ontologyWorkspaceDetailSchema.parse(updated)
  })

  app.get('/api/workspaces/:workspaceId/drift', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const report = await driftService.checkWorkspaceDrift(workspaceId)
    return schemaDriftReportSchema.parse(report)
  })
}
