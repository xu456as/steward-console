import type { FastifyInstance } from 'fastify'
import { sandboxQueryInputSchema, sandboxTraceSchema } from '@shared'
import type { Nl2SqlSandboxService } from '../services/nl2sqlSandboxService.js'

export function registerSandboxRoutes(
  app: FastifyInstance,
  sandboxService: Nl2SqlSandboxService,
): void {
  app.post('/api/sandbox/query', async (request) => {
    const input = sandboxQueryInputSchema.parse(request.body)
    const trace = await sandboxService.runVerification(input)
    return sandboxTraceSchema.parse(trace)
  })

  app.get('/api/sandbox/history/:workspaceId', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const runs = await sandboxService.listHistory(workspaceId)
    return runs.map((r) => sandboxTraceSchema.parse(r))
  })
}
