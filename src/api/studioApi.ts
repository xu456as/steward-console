import {
  catalogTableDetailSchema,
  catalogTablesResponseSchema,
  catalogTreeResponseSchema,
  copilotSessionSchema,
  copilotStreamEventSchema,
  copilotTurnResponseSchema,
  dataAgentConfigResponseSchema,
  dataAgentTestResultSchema,
  healthCheckResponseSchema,
  ontologyProposalBatchSchema,
  ontologyVersionRecordSchema,
  ontologyWorkspaceDetailSchema,
  ontologyWorkspaceSummarySchema,
  openMetadataConfigResponseSchema,
  openMetadataTestResultSchema,
  prePublishValidationReportSchema,
  sandboxSessionSchema,
  sandboxTraceSchema,
  schemaDriftReportSchema,
  versionDiffResultSchema,
  type CatalogTableDetail,
  type CatalogTablesResponse,
  type CatalogTreeResponse,
  type CopilotSession,
  type CopilotStreamEvent,
  type CopilotTurnInput,
  type CopilotTurnResponse,
  type CreateSandboxSessionInput,
  type CreateVersionInput,
  type CreateWorkspaceInput,
  type DataAgentConfigResponse,
  type DataAgentTestResult,
  type HealthCheckResponse,
  type OntologyDraft,
  type OntologyProposalBatch,
  type OntologyVersionRecord,
  type OntologyWorkspaceDetail,
  type OntologyWorkspaceSummary,
  type OpenMetadataConfigResponse,
  type OpenMetadataTestResult,
  type PrePublishValidationReport,
  type SandboxQueryInput,
  type SandboxSession,
  type SandboxStreamEvent,
  type SandboxTrace,
  type SaveDataAgentConfigInput,
  type SaveOpenMetadataConfigInput,
  type SchemaDriftReport,
  type UpdateWorkspaceInput,
  type VersionDiffResult,
  type WorkspaceSkill,
} from '@shared'
import { API_BASE_URL, ApiError, request } from './http'
import { ensureWorkflowTrace } from './mock/sandboxFixtures'
import { streamTraceWorkflowEvents } from './mock/sandboxEngine'
import { mockStudioApi } from './mock/studioApiMock'

const httpLocalSessions = new Map<string, SandboxSession[]>()

export interface CatalogTableSearchParams {
  q?: string
  domain?: string
  service?: string
  database?: string
  schema?: string
  limit?: number
  after?: string
}

export const httpStudioApi = {
  async getHealth(): Promise<HealthCheckResponse> {
    const raw = await request<unknown>('/health')
    return healthCheckResponseSchema.parse(raw)
  },

  async getOpenMetadataConfig(): Promise<OpenMetadataConfigResponse> {
    const raw = await request<unknown>('/openmetadata/config')
    return openMetadataConfigResponseSchema.parse(raw)
  },

  async saveOpenMetadataConfig(
    input: SaveOpenMetadataConfigInput,
  ): Promise<OpenMetadataConfigResponse> {
    const raw = await request<unknown>('/openmetadata/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    })
    return openMetadataConfigResponseSchema.parse(raw)
  },

  async testOpenMetadataConnection(
    override?: SaveOpenMetadataConfigInput,
  ): Promise<OpenMetadataTestResult> {
    const raw = await request<unknown>('/openmetadata/test', {
      method: 'POST',
      body: JSON.stringify(override ?? {}),
    })
    return openMetadataTestResultSchema.parse(raw)
  },

  async getCatalogTree(): Promise<CatalogTreeResponse> {
    const raw = await request<unknown>('/openmetadata/catalog/tree')
    return catalogTreeResponseSchema.parse(raw)
  },

  async listCatalogTables(params: CatalogTableSearchParams = {}): Promise<CatalogTablesResponse> {
    const qs = new URLSearchParams()
    if (params.q) qs.set('q', params.q)
    if (params.domain) qs.set('domain', params.domain)
    if (params.service) qs.set('service', params.service)
    if (params.database) qs.set('database', params.database)
    if (params.schema) qs.set('schema', params.schema)
    if (params.limit) qs.set('limit', String(params.limit))
    if (params.after) qs.set('after', params.after)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    const raw = await request<unknown>(`/openmetadata/catalog/tables${suffix}`)
    return catalogTablesResponseSchema.parse(raw)
  },

  async getCatalogTableDetail(fqn: string): Promise<CatalogTableDetail> {
    const raw = await request<unknown>(`/openmetadata/catalog/tables/${encodeURIComponent(fqn)}`)
    return catalogTableDetailSchema.parse(raw)
  },

  async listWorkspaces(): Promise<OntologyWorkspaceSummary[]> {
    const raw = await request<unknown[]>('/workspaces')
    return raw.map((item) => ontologyWorkspaceSummarySchema.parse(item))
  },

  async createWorkspace(input: CreateWorkspaceInput): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>('/workspaces', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async getWorkspace(workspaceId: string): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}`)
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await request<void>(`/workspaces/${encodeURIComponent(workspaceId)}`, {
      method: 'DELETE',
    })
  },

  async saveWorkspaceSkills(
    workspaceId: string,
    skills: WorkspaceSkill[],
  ): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/skills`, {
      method: 'PUT',
      body: JSON.stringify({ skills }),
    })
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async saveDraft(workspaceId: string, draft: OntologyDraft): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/draft`, {
      method: 'PUT',
      body: JSON.stringify(draft),
    })
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async deleteObjectType(
    workspaceId: string,
    objectId: string,
    cascade = false,
  ): Promise<OntologyWorkspaceDetail> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/draft/objects/${encodeURIComponent(objectId)}?cascade=${cascade ? 'true' : 'false'}`,
      { method: 'DELETE' },
    )
    return ontologyWorkspaceDetailSchema.parse(raw)
  },

  async getWorkspaceDrift(workspaceId: string): Promise<SchemaDriftReport> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/drift`)
    return schemaDriftReportSchema.parse(raw)
  },

  async getDataAgentConfig(): Promise<DataAgentConfigResponse> {
    const raw = await request<unknown>('/dataagent/config')
    return dataAgentConfigResponseSchema.parse(raw)
  },

  async saveDataAgentConfig(input: SaveDataAgentConfigInput): Promise<DataAgentConfigResponse> {
    const raw = await request<unknown>('/dataagent/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    })
    return dataAgentConfigResponseSchema.parse(raw)
  },

  async testDataAgentConnection(override?: SaveDataAgentConfigInput): Promise<DataAgentTestResult> {
    const raw = await request<unknown>('/dataagent/test', {
      method: 'POST',
      body: JSON.stringify(override ?? {}),
    })
    return dataAgentTestResultSchema.parse(raw)
  },

  async getPendingProposal(workspaceId: string): Promise<OntologyProposalBatch | null> {
    const raw = await request<unknown | null>(
      `/workspaces/${encodeURIComponent(workspaceId)}/proposals`,
    )
    return raw ? ontologyProposalBatchSchema.parse(raw) : null
  },

  async generateInitialDraft(
    workspaceId: string,
    body: { tableFqns?: string[]; instruction?: string } = {},
  ): Promise<OntologyProposalBatch> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/proposals/initial-draft`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    )
    return ontologyProposalBatchSchema.parse(raw)
  },

  async editProposalItem(
    workspaceId: string,
    itemId: string,
    after: Record<string, unknown>,
  ): Promise<OntologyProposalBatch> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/proposals/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ after }),
      },
    )
    return ontologyProposalBatchSchema.parse(raw)
  },

  async resolveProposalItem(
    workspaceId: string,
    itemId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    const raw = await request<{ workspace: unknown; proposal: unknown | null }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/proposals/items/${encodeURIComponent(itemId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    )
    return {
      workspace: ontologyWorkspaceDetailSchema.parse(raw.workspace),
      proposal: raw.proposal ? ontologyProposalBatchSchema.parse(raw.proposal) : null,
    }
  },

  async resolveAllProposals(
    workspaceId: string,
    action: 'accept' | 'reject',
  ): Promise<{ workspace: OntologyWorkspaceDetail; proposal: OntologyProposalBatch | null }> {
    const raw = await request<{ workspace: unknown; proposal: unknown | null }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/proposals/resolve-all`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    )
    return {
      workspace: ontologyWorkspaceDetailSchema.parse(raw.workspace),
      proposal: raw.proposal ? ontologyProposalBatchSchema.parse(raw.proposal) : null,
    }
  },

  async getCopilotSession(workspaceId: string): Promise<CopilotSession> {
    const raw = await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/copilot`)
    return copilotSessionSchema.parse(raw)
  },

  async runCopilotTurn(
    workspaceId: string,
    input: CopilotTurnInput,
  ): Promise<CopilotTurnResponse> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/copilot/turns`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    )
    return copilotTurnResponseSchema.parse(raw)
  },

  async streamCopilotTurn(
    workspaceId: string,
    input: CopilotTurnInput,
    onEvent: (event: CopilotStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<CopilotTurnResponse | null> {
    const url = `${API_BASE_URL}/workspaces/${encodeURIComponent(workspaceId)}/copilot/turns/stream`
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(input),
        signal,
      })
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null
      throw new ApiError('Network error — unable to reach the Steward API.', 0)
    }

    if (!response.ok) {
      let detail = `Copilot stream failed with status ${response.status}`
      try {
        const payload = (await response.json()) as { message?: string }
        if (payload.message) detail = payload.message
      } catch {
        // ignore
      }
      throw new ApiError(detail, response.status)
    }

    let completed: CopilotTurnResponse | null = null
    let streamError: string | null = null

    const processChunk = (chunk: string, state: { buffer: string }) => {
      state.buffer += chunk.replace(/\r\n/g, '\n')
      let idx = state.buffer.indexOf('\n\n')
      while (idx >= 0) {
        const block = state.buffer.slice(0, idx)
        state.buffer = state.buffer.slice(idx + 2)
        const dataLines = block
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
        if (dataLines.length > 0) {
          const rawJson = dataLines.join('\n').trim()
          if (rawJson && rawJson !== '[DONE]') {
            const event = copilotStreamEventSchema.parse(JSON.parse(rawJson))
            onEvent(event)
            if (event.type === 'turn_completed') {
              completed = event.response
            } else if (event.type === 'error') {
              streamError = event.message
            }
          }
        }
        idx = state.buffer.indexOf('\n\n')
      }
    }

    const sseState = { buffer: '' }
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          processChunk(decoder.decode(value, { stream: true }), sseState)
        }
        const rest = decoder.decode()
        if (rest) processChunk(rest, sseState)
      } finally {
        reader.releaseLock()
      }
    } else {
      processChunk(await response.text(), sseState)
    }

    if (sseState.buffer.trim()) {
      processChunk('\n\n', sseState)
    }

    if (streamError) {
      throw new ApiError(streamError, 500)
    }
    return completed
  },

  async cancelCopilotTurn(workspaceId: string): Promise<void> {
    await request<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/copilot/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
  },

  async validatePrePublish(workspaceId: string): Promise<PrePublishValidationReport> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/validation`,
    )
    return prePublishValidationReportSchema.parse(raw)
  },

  async listVersions(workspaceId: string): Promise<OntologyVersionRecord[]> {
    const raw = await request<unknown[]>(
      `/workspaces/${encodeURIComponent(workspaceId)}/versions`,
    )
    return raw.map((item) => ontologyVersionRecordSchema.parse(item))
  },

  async createVersion(
    workspaceId: string,
    input: CreateVersionInput,
  ): Promise<{ version: OntologyVersionRecord; validation: PrePublishValidationReport }> {
    const raw = await request<{ version: unknown; validation: unknown }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    )
    return {
      version: ontologyVersionRecordSchema.parse(raw.version),
      validation: prePublishValidationReportSchema.parse(raw.validation),
    }
  },

  async diffVersions(
    workspaceId: string,
    fromRef: string,
    toRef: string,
  ): Promise<VersionDiffResult> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/versions/diff?from=${encodeURIComponent(fromRef)}&to=${encodeURIComponent(toRef)}`,
    )
    return versionDiffResultSchema.parse(raw)
  },

  async syncVersion(workspaceId: string, versionId: string): Promise<OntologyVersionRecord> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/versions/${encodeURIComponent(versionId)}/sync`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    return ontologyVersionRecordSchema.parse(raw)
  },

  async rollbackVersion(workspaceId: string, versionId: string): Promise<OntologyVersionRecord> {
    const raw = await request<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/versions/${encodeURIComponent(versionId)}/rollback`,
      { method: 'POST', body: JSON.stringify({}) },
    )
    return ontologyVersionRecordSchema.parse(raw)
  },

  async listSandboxSessions(workspaceId: string): Promise<SandboxSession[]> {
    const history = await httpStudioApi.listSandboxHistory(workspaceId)
    const local = httpLocalSessions.get(workspaceId) ?? []
    const byId = new Map<string, SandboxSession>()

    for (const s of local) {
      byId.set(s.id, { ...s, traces: [...s.traces] })
    }

    for (const rawTrace of history) {
      const trace: SandboxTrace = {
        ...rawTrace,
        workflow: ensureWorkflowTrace(rawTrace),
      }
      const sid = trace.sessionId ?? `sess_hist_${workspaceId}`
      const existing = byId.get(sid)
      if (existing) {
        if (!existing.traces.some((t) => t.id === trace.id)) {
          existing.traces.push(trace)
        }
        if (trace.createdAt > existing.updatedAt) existing.updatedAt = trace.createdAt
      } else {
        byId.set(sid, {
          id: sid,
          workspaceId,
          title:
            trace.question.length > 48
              ? `${trace.question.slice(0, 48).trim()}…`
              : trace.question,
          mode: trace.mode,
          versionId: null,
          versionLabel: trace.mode === 'published' ? 'Published' : 'Draft',
          description: 'Recorded sandbox evaluation session.',
          tags: [trace.mode === 'published' ? 'OM Published' : 'Studio Draft'],
          createdAt: trace.createdAt,
          updatedAt: trace.createdAt,
          traces: [trace],
        })
      }
    }

    const sessions = Array.from(byId.values())
      .map((s) => ({
        ...s,
        traces: s.traces.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

    httpLocalSessions.set(workspaceId, sessions)
    return sessions.map((s) => sandboxSessionSchema.parse(s))
  },

  async createSandboxSession(input: CreateSandboxSessionInput): Promise<SandboxSession> {
    const existing = httpLocalSessions.get(input.workspaceId) ?? []
    const now = new Date().toISOString()
    const created: SandboxSession = sandboxSessionSchema.parse({
      id: `sess_${Date.now().toString(36)}_${existing.length + 1}`,
      workspaceId: input.workspaceId,
      title: input.title?.trim() || `New Session #${existing.length + 1}`,
      mode: input.mode ?? 'draft',
      versionId: input.versionId ?? null,
      versionLabel: input.versionLabel?.trim() || (input.mode === 'published' ? 'Published' : 'Draft'),
      description: 'Interactive NL2SQL evaluation session.',
      tags: ['Interactive'],
      createdAt: now,
      updatedAt: now,
      traces: [],
    })
    httpLocalSessions.set(input.workspaceId, [created, ...existing])
    return created
  },

  async deleteSandboxSession(workspaceId: string, sessionId: string): Promise<void> {
    const existing = httpLocalSessions.get(workspaceId) ?? []
    httpLocalSessions.set(
      workspaceId,
      existing.filter((s) => s.id !== sessionId),
    )
  },

  async runSandboxQuery(input: SandboxQueryInput): Promise<SandboxTrace> {
    const raw = await request<unknown>('/sandbox/query', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const parsed = sandboxTraceSchema.parse(raw)
    return {
      ...parsed,
      sessionId: parsed.sessionId ?? input.sessionId,
      workflow: ensureWorkflowTrace(parsed),
    }
  },

  async streamSandboxQuery(
    input: SandboxQueryInput,
    onEvent: (event: SandboxStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<SandboxTrace | null> {
    const trace = await httpStudioApi.runSandboxQuery(input)
    const wait = (ms: number, sig?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (sig?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'))
          return
        }
        const timer = setTimeout(resolve, ms)
        sig?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })

    try {
      await streamTraceWorkflowEvents(trace, onEvent, wait, signal, 0.7)
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null
      throw err
    }

    if (input.sessionId) {
      const sessions = httpLocalSessions.get(input.workspaceId) ?? []
      const target = sessions.find((s) => s.id === input.sessionId)
      if (target) {
        if (target.traces.length === 0 && target.title.startsWith('New Session')) {
          target.title =
            trace.question.length > 48
              ? `${trace.question.slice(0, 48).trim()}…`
              : trace.question
        }
        target.traces.push(trace)
        target.mode = trace.mode
        target.updatedAt = trace.createdAt
      }
    }

    return trace
  },

  async listSandboxHistory(workspaceId: string): Promise<SandboxTrace[]> {
    const raw = await request<unknown[]>(
      `/sandbox/history/${encodeURIComponent(workspaceId)}`,
    )
    return raw.map((item) => sandboxTraceSchema.parse(item))
  },
}

export type StudioApi = typeof httpStudioApi

const useMockStudioApi = import.meta.env.VITE_USE_MOCK !== 'false'

/**
 * Single entry point for Ontology Modeling Studio API calls.
 * Defaults to the in-browser mock implementation so demos work without starting the backend.
 * Set VITE_USE_MOCK=false to connect to the real Fastify backend.
 */
export const studioApi: StudioApi = useMockStudioApi ? mockStudioApi : httpStudioApi
export const isMockStudioApi = useMockStudioApi
