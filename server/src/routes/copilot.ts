import type { FastifyInstance } from 'fastify'
import {
  copilotSessionSchema,
  copilotTurnInputSchema,
  copilotTurnResponseSchema,
  type CopilotStreamEvent,
} from '@shared'
import type { CopilotService } from '../services/copilotService.js'

export function registerCopilotRoutes(
  app: FastifyInstance,
  copilotService: CopilotService,
): void {
  app.get('/api/workspaces/:workspaceId/copilot', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const session = await copilotService.getSession(workspaceId)
    return copilotSessionSchema.parse(session)
  })

  app.post('/api/workspaces/:workspaceId/copilot/turns', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const input = copilotTurnInputSchema.parse(request.body ?? {})
    const response = await copilotService.runTurn(workspaceId, input)
    return copilotTurnResponseSchema.parse(response)
  })

  app.post('/api/workspaces/:workspaceId/copilot/turns/stream', async (request, reply) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const input = copilotTurnInputSchema.parse(request.body ?? {})

    reply.hijack()
    const rawRes = reply.raw
    const origin = request.headers.origin
    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    }
    if (origin) {
      headers['Access-Control-Allow-Origin'] = origin
      headers['Access-Control-Allow-Credentials'] = 'true'
    }
    rawRes.writeHead(200, headers)

    const sendEvent = (event: CopilotStreamEvent) => {
      if (rawRes.writableEnded || rawRes.destroyed) return
      rawRes.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    const abortController = new AbortController()
    const onResClose = () => {
      if (!rawRes.writableEnded) {
        abortController.abort()
      }
    }
    rawRes.on('close', onResClose)

    try {
      await copilotService.runTurnStream(workspaceId, input, sendEvent, abortController.signal)
    } catch (error) {
      const err = error as Error & { code?: string }
      sendEvent({
        type: 'error',
        code: err.code ?? (abortController.signal.aborted ? 'CANCELLED' : 'INTERNAL_ERROR'),
        message: err.message || 'Copilot turn failed.',
      })
    } finally {
      rawRes.off('close', onResClose)
      if (!rawRes.writableEnded) {
        rawRes.end()
      }
    }
  })

  app.post('/api/workspaces/:workspaceId/copilot/cancel', async (request) => {
    const { workspaceId } = request.params as { workspaceId: string }
    const cancelled = copilotService.cancelActiveTurn(workspaceId)
    return { cancelled }
  })
}
