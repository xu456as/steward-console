import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  dataAgentConfigResponseSchema,
  dataAgentTestResultSchema,
  ontologyProposalBatchSchema,
  ontologyWorkspaceDetailSchema,
  saveDataAgentConfigInputSchema,
} from '@shared'
import type { DataAgentService } from '../services/dataAgentService.js'
import type { ProposalService } from '../services/proposalService.js'

const initialDraftBodySchema = z.object({
  tableFqns: z.array(z.string()).optional(),
  instruction: z.string().optional(),
})

const resolveActionSchema = z.object({
  action: z.enum(['accept', 'reject']),
})

const editItemBodySchema = z.object({
  after: z.record(z.string(), z.unknown()),
})

export function registerProposalRoutes(
  app: FastifyInstance,
  dataAgentService: DataAgentService,
  proposalService: ProposalService,
): void {
  app.get('/api/dataagent/config', async () => {
    const cfg = await dataAgentService.getPublicConfig()
    return dataAgentConfigResponseSchema.parse(cfg)
  })

  app.put('/api/dataagent/config', async (request, reply) => {
    const input = saveDataAgentConfigInputSchema.parse(request.body)
    try {
      const saved = await dataAgentService.saveConfig(input)
      return dataAgentConfigResponseSchema.parse(saved)
    } catch (error) {
      return reply.status(400).send({
        message: error instanceof Error ? error.message : 'Invalid DataAgent configuration.',
      })
    }
  })

  app.post('/api/dataagent/test', async (request) => {
    const body = request.body as Record<string, unknown> | undefined
    const override =
      body && typeof body.baseUrl === 'string' && body.baseUrl.trim()
        ? saveDataAgentConfigInputSchema.parse(body)
        : undefined
    const res = await dataAgentService.testConnection(override)
    return dataAgentTestResultSchema.parse(res)
  })

  app.get('/api/workspaces/:workspaceId/proposals', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const batch = await proposalService.getPendingProposal(workspaceId)
    return batch ? ontologyProposalBatchSchema.parse(batch) : null
  })

  app.post('/api/workspaces/:workspaceId/proposals/initial-draft', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const body = initialDraftBodySchema.parse(request.body ?? {})
    const result = await proposalService.generateInitialDraft(workspaceId, body)
    return ontologyProposalBatchSchema.parse(result.batch)
  })

  app.patch('/api/workspaces/:workspaceId/proposals/items/:itemId', async (request) => {
    const { workspaceId, itemId } = request.params as { workspaceId: string; itemId: string }
    const body = editItemBodySchema.parse(request.body)
    const updated = await proposalService.editProposalItem(workspaceId, itemId, body.after)
    return ontologyProposalBatchSchema.parse(updated)
  })

  app.post('/api/workspaces/:workspaceId/proposals/items/:itemId/resolve', async (request) => {
    const { workspaceId, itemId } = request.params as { workspaceId: string; itemId: string }
    const body = resolveActionSchema.parse(request.body)
    const res = await proposalService.resolveItem(workspaceId, itemId, body.action)
    return {
      workspace: ontologyWorkspaceDetailSchema.parse(res.workspace),
      proposal: res.proposal ? ontologyProposalBatchSchema.parse(res.proposal) : null,
    }
  })

  app.post('/api/workspaces/:workspaceId/proposals/resolve-all', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const body = resolveActionSchema.parse(request.body)
    const res = await proposalService.resolveAll(workspaceId, body.action)
    return {
      workspace: ontologyWorkspaceDetailSchema.parse(res.workspace),
      proposal: res.proposal ? ontologyProposalBatchSchema.parse(res.proposal) : null,
    }
  })
}
