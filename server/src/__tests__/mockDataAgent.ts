import type { FetchLike } from '../services/openmetadataClient.js'

export interface MockDataAgentRunRequest {
  threadId: string
  runId: string
  messages: Array<{ id: string; role: string; content: string }>
  context?: Array<{ description: string; value: string }>
  answers?: Record<string, string>
}

export function encodeAgUiSse(events: Array<Record<string, unknown>>): Response {
  const payload = events.map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join('')
  return new Response(payload, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  })
}

export function createMockDataAgentFetch(options: {
  model?: string
  plugins?: string[]
  ready?: boolean
  onRun: (req: MockDataAgentRunRequest, callIndex: number) => Array<Record<string, unknown>> | Response
}): FetchLike {
  let runCount = 0
  return async (input, init) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.endsWith('/healthz') && method === 'GET') {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'ok',
            conversation: {
              ready: options.ready ?? true,
              protocol: 'dataagent',
              instanceId: 'da-test-1',
              model: options.model ?? 'gpt-4o-mini',
              plugins: options.plugins ?? ['nl2sql', 'steward-console'],
              entry: null,
              user: 'default',
              timeoutSeconds: 180,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (url.endsWith('/api/v1/runs') && method === 'POST') {
      runCount += 1
      const req = JSON.parse(String(init?.body ?? '{}')) as MockDataAgentRunRequest
      const res = options.onRun(req, runCount)
      if (res instanceof Response) return res
      return encodeAgUiSse(res)
    }

    if (url.includes('/api/v1/runs/') && url.endsWith('/cancel') && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    return new Response(
      JSON.stringify({ success: false, error: { code: 'RESOURCE_NOT_FOUND', message: 'Not found' } }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    )
  }
}
