import crypto from 'node:crypto'
import type {
  CopilotStreamEvent,
  CopilotToolEvent,
  DataAgentConfigResponse,
  DataAgentRuntimeInfo,
  DataAgentTestResult,
  SaveDataAgentConfigInput,
} from '@shared'
import { decryptSecret, encryptSecret, maskSecret } from '../crypto/secrets.js'
import type { DatabaseAdapter } from '../db/adapter.js'
import type { FetchLike } from './openmetadataClient.js'

const DATAAGENT_SETTINGS_KEY = 'dataagent_provider'
const DEFAULT_DATAAGENT_URL = 'http://127.0.0.1:8790'
const DEFAULT_TIMEOUT_MS = 180_000
const STEWARD_PLUGIN_ID = 'steward-console'

interface StoredDataAgentSettings {
  baseUrl: string
  encryptedAuthToken: string | null
  maskedAuthToken: string
  timeoutMs: number
  lastTestedAt: string | null
  lastTestOk: boolean | null
  lastTestMessage: string | null
  lastAgentInfo: DataAgentRuntimeInfo | null
  updatedAt: string
}

export interface ResolvedDataAgentConfig {
  baseUrl: string
  authToken: string
  timeoutMs: number
  source: 'settings' | 'env'
}

export interface DataAgentHumanFeedbackItem {
  interruptId: string
  message: string
  options?: string[]
  validationError?: string
}

export interface DataAgentRunResult {
  threadId: string
  runId: string
  finalText: string
  status: 'completed' | 'waiting_for_input'
  durationMs: number | null
  toolEvents: CopilotToolEvent[]
  proposalPayload: Record<string, unknown> | null
  questionsPayload: unknown[] | null
  sandboxSqlPayload: { sql: string; rationale?: string; dialect?: string } | null
  pendingInteractions: DataAgentHumanFeedbackItem[]
}

export interface DataAgentContextItem {
  description: string
  value: string
}

export interface DataAgentRunOptions {
  threadId: string
  message?: string
  answers?: Record<string, string>
  context?: DataAgentContextItem[]
  onEvent?: (event: CopilotStreamEvent) => void
  signal?: AbortSignal
  configOverride?: ResolvedDataAgentConfig
}

/**
 * Normalizes any identifier to satisfy DataAgent's strict opaque ID regex:
 * `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`
 */
export function toSafeDataAgentId(raw: string, prefix = 'st'): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  const candidate = cleaned && /^[A-Za-z0-9]/.test(cleaned) ? cleaned : `${prefix}-${cleaned || crypto.randomUUID().slice(0, 8)}`
  return candidate.slice(0, 128)
}

function tryParseJson(raw: unknown): unknown {
  if (typeof raw === 'object' && raw !== null) return raw
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return null
    }
  }
  return null
}

function summarizeToolResult(toolName: string, parsed: unknown, rawText: string): string {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>
    if (rec.kind === 'steward.modeling_proposal') {
      const prop = rec.proposal as Record<string, unknown> | undefined
      return String(prop?.summary ?? 'Emitted ontology proposal')
    }
    if (rec.kind === 'steward.modeling_questions') {
      const count = Array.isArray(rec.questions) ? rec.questions.length : 0
      return `Prepared ${count} clarification question(s)`
    }
    if (rec.kind === 'steward.sandbox_context') {
      return `Saved ${String(rec.table_count ?? 0)} bound table(s) for NL2SQL`
    }
    if (rec.kind === 'steward.sandbox_sql') {
      return String(rec.rationale || 'Emitted verified SQL query')
    }
    if (typeof rec.error === 'string') {
      return rec.error.slice(0, 160)
    }
  }
  const short = rawText.replace(/\s+/g, ' ').trim()
  if (!short) return `${toolName} completed`
  return short.length > 140 ? `${short.slice(0, 140)}…` : short
}

function extractAssistantTextFromMessages(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i] as Record<string, unknown> | null
    if (!msg || msg.role !== 'assistant') continue
    if (typeof msg.content === 'string' && msg.content.trim()) {
      return msg.content
    }
    if (Array.isArray(msg.content)) {
      const joined = msg.content
        .map((part) => {
          if (typeof part === 'string') return part
          if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
            return String((part as Record<string, unknown>).text)
          }
          return ''
        })
        .filter(Boolean)
        .join('\n')
        .trim()
      if (joined) return joined
    }
  }
  return ''
}

function shortToolDisplayName(fullName: string): string {
  if (fullName.startsWith('steward-console__')) {
    return fullName.slice('steward-console__'.length)
  }
  if (fullName.startsWith('mcp__')) {
    const parts = fullName.split('__')
    return parts.length >= 4 ? `om:${parts.slice(3).join('__')}` : fullName
  }
  return fullName
}

export class DataAgentService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly secretKey: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private async readStored(): Promise<StoredDataAgentSettings | null> {
    const row = await this.db.queryOne<{ value_json: string }>(
      'SELECT value_json FROM studio_settings WHERE key = $1',
      [DATAAGENT_SETTINGS_KEY],
    )
    if (!row) return null
    return JSON.parse(row.value_json) as StoredDataAgentSettings
  }

  private async writeStored(data: StoredDataAgentSettings): Promise<void> {
    const json = JSON.stringify(data)
    const exists = await this.db.queryOne<{ key: string }>(
      'SELECT key FROM studio_settings WHERE key = $1',
      [DATAAGENT_SETTINGS_KEY],
    )
    if (exists) {
      await this.db.execute(
        'UPDATE studio_settings SET value_json = $1, updated_at = $2 WHERE key = $3',
        [json, data.updatedAt, DATAAGENT_SETTINGS_KEY],
      )
    } else {
      await this.db.execute(
        'INSERT INTO studio_settings (key, value_json, updated_at) VALUES ($1, $2, $3)',
        [DATAAGENT_SETTINGS_KEY, json, data.updatedAt],
      )
    }
  }

  async resolveConfig(): Promise<ResolvedDataAgentConfig | null> {
    const stored = await this.readStored()
    if (stored?.baseUrl) {
      return {
        baseUrl: stored.baseUrl.replace(/\/+$/, ''),
        authToken: stored.encryptedAuthToken
          ? decryptSecret(stored.encryptedAuthToken, this.secretKey)
          : '',
        timeoutMs: stored.timeoutMs || DEFAULT_TIMEOUT_MS,
        source: 'settings',
      }
    }

    const envUrl = this.env.DATAAGENT_BASE_URL?.trim() || ''
    if (envUrl) {
      const envToken = this.env.DATAAGENT_AUTH_TOKEN?.trim() || ''
      const envTimeout = Number.parseInt(this.env.DATAAGENT_TIMEOUT_MS ?? '', 10)
      return {
        baseUrl: envUrl.replace(/\/+$/, ''),
        authToken: envToken,
        timeoutMs:
          Number.isFinite(envTimeout) && envTimeout >= 5000 ? envTimeout : DEFAULT_TIMEOUT_MS,
        source: 'env',
      }
    }
    return null
  }

  async getPublicConfig(): Promise<DataAgentConfigResponse> {
    const stored = await this.readStored()
    if (stored?.baseUrl) {
      return {
        configured: true,
        baseUrl: stored.baseUrl,
        hasAuthToken: Boolean(stored.encryptedAuthToken),
        maskedAuthToken: stored.maskedAuthToken,
        timeoutMs: stored.timeoutMs || DEFAULT_TIMEOUT_MS,
        source: 'settings',
        lastTestedAt: stored.lastTestedAt,
        lastTestOk: stored.lastTestOk,
        lastTestMessage: stored.lastTestMessage,
        lastAgentInfo: stored.lastAgentInfo ?? null,
      }
    }

    const envCfg = await this.resolveConfig()
    if (envCfg) {
      return {
        configured: true,
        baseUrl: envCfg.baseUrl,
        hasAuthToken: Boolean(envCfg.authToken),
        maskedAuthToken: envCfg.authToken ? maskSecret(envCfg.authToken) : '',
        timeoutMs: envCfg.timeoutMs,
        source: 'env',
        lastTestedAt: null,
        lastTestOk: null,
        lastTestMessage: 'Configured via DATAAGENT_BASE_URL environment variable.',
        lastAgentInfo: null,
      }
    }

    return {
      configured: false,
      baseUrl: DEFAULT_DATAAGENT_URL,
      hasAuthToken: false,
      maskedAuthToken: '',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      source: 'none',
      lastTestedAt: null,
      lastTestOk: null,
      lastTestMessage: null,
      lastAgentInfo: null,
    }
  }

  async saveConfig(input: SaveDataAgentConfigInput): Promise<DataAgentConfigResponse> {
    const normalizedUrl = input.baseUrl.trim().replace(/\/+$/, '')
    try {
      const u = new URL(normalizedUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        throw new Error('DataAgent URL must use http:// or https://')
      }
    } catch {
      throw new Error('Enter a valid DataAgent server URL (e.g. http://127.0.0.1:8790).')
    }

    const existing = await this.readStored()
    const now = new Date().toISOString()

    let encryptedAuthToken = existing?.encryptedAuthToken ?? null
    let maskedAuthToken = existing?.maskedAuthToken ?? ''
    if (typeof input.authToken === 'string' && input.authToken.trim().length > 0) {
      const raw = input.authToken.trim()
      encryptedAuthToken = encryptSecret(raw, this.secretKey)
      maskedAuthToken = maskSecret(raw)
    }

    await this.writeStored({
      baseUrl: normalizedUrl,
      encryptedAuthToken,
      maskedAuthToken,
      timeoutMs: input.timeoutMs ?? existing?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      lastTestedAt: existing?.lastTestedAt ?? null,
      lastTestOk: existing?.lastTestOk ?? null,
      lastTestMessage: existing?.lastTestMessage ?? null,
      lastAgentInfo: existing?.lastAgentInfo ?? null,
      updatedAt: now,
    })

    return this.getPublicConfig()
  }

  private buildHeaders(authToken: string, accept = 'application/json'): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: accept,
    }
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`
    }
    return headers
  }

  async testConnection(override?: SaveDataAgentConfigInput): Promise<DataAgentTestResult> {
    const start = performance.now()
    const checkedAt = new Date().toISOString()

    let cfg: ResolvedDataAgentConfig | null
    if (override?.baseUrl) {
      const existing = await this.readStored()
      const authToken =
        override.authToken?.trim() ||
        (existing?.encryptedAuthToken
          ? decryptSecret(existing.encryptedAuthToken, this.secretKey)
          : '')
      cfg = {
        baseUrl: override.baseUrl.trim().replace(/\/+$/, ''),
        authToken,
        timeoutMs: override.timeoutMs ?? existing?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        source: 'settings',
      }
    } else {
      cfg = await this.resolveConfig()
    }

    if (!cfg) {
      return {
        ok: false,
        ready: false,
        model: '',
        plugins: [],
        pluginInstalled: false,
        instanceId: '',
        latencyMs: 0,
        message: 'DataAgent service is not configured.',
        checkedAt,
      }
    }

    try {
      const response = await this.fetchImpl(`${cfg.baseUrl}/healthz`, {
        method: 'GET',
        headers: this.buildHeaders(cfg.authToken),
      })
      const rawText = await response.text()
      const latencyMs = Math.round(performance.now() - start)
      if (!response.ok) {
        throw new Error(`DataAgent /healthz returned HTTP ${response.status}: ${rawText.slice(0, 200)}`)
      }

      const envelope = JSON.parse(rawText) as {
        success?: boolean
        data?: {
          status?: string
          conversation?: {
            ready?: boolean
            model?: string
            plugins?: string[]
            instanceId?: string
            entry?: string | null
            timeoutSeconds?: number
          }
        }
        conversation?: {
          ready?: boolean
          model?: string
          plugins?: string[]
          instanceId?: string
          entry?: string | null
          timeoutSeconds?: number
        }
      }

      const conv = envelope.data?.conversation ?? envelope.conversation ?? {}
      const ready = Boolean(conv.ready)
      const model = String(conv.model ?? '')
      const plugins = Array.isArray(conv.plugins) ? conv.plugins.map(String) : []
      const pluginInstalled = plugins.includes(STEWARD_PLUGIN_ID)
      const instanceId = String(conv.instanceId ?? '')

      const agentInfo: DataAgentRuntimeInfo = {
        ready,
        model,
        plugins,
        pluginInstalled,
        instanceId,
        entry: typeof conv.entry === 'string' ? conv.entry : null,
        timeoutSeconds: typeof conv.timeoutSeconds === 'number' ? conv.timeoutSeconds : null,
      }

      const message = !ready
        ? `Reached DataAgent (${latencyMs}ms), but conversation engine is not ready yet.`
        : pluginInstalled
          ? `Connected to DataAgent (${model || 'default model'}, steward-console plugin active, ${latencyMs}ms).`
          : `Connected to DataAgent (${model || 'default model'}, ${latencyMs}ms). Tip: start DataAgent with examples/steward-console.yaml to enable structured modeling & NL2SQL tools.`

      const stored = await this.readStored()
      if (stored) {
        stored.lastTestedAt = checkedAt
        stored.lastTestOk = ready
        stored.lastTestMessage = message
        stored.lastAgentInfo = agentInfo
        stored.updatedAt = checkedAt
        await this.writeStored(stored)
      }

      return {
        ok: ready,
        ready,
        model,
        plugins,
        pluginInstalled,
        instanceId,
        latencyMs,
        message,
        checkedAt,
      }
    } catch (error) {
      const latencyMs = Math.round(performance.now() - start)
      const message = error instanceof Error ? error.message : String(error)
      const stored = await this.readStored()
      if (stored) {
        stored.lastTestedAt = checkedAt
        stored.lastTestOk = false
        stored.lastTestMessage = message
        stored.updatedAt = checkedAt
        await this.writeStored(stored)
      }
      return {
        ok: false,
        ready: false,
        model: '',
        plugins: [],
        pluginInstalled: false,
        instanceId: '',
        latencyMs,
        message,
        checkedAt,
      }
    }
  }

  async cancelRun(runId: string, configOverride?: ResolvedDataAgentConfig): Promise<boolean> {
    const cfg = configOverride ?? (await this.resolveConfig())
    if (!cfg) return false
    try {
      const response = await this.fetchImpl(
        `${cfg.baseUrl}/api/v1/runs/${encodeURIComponent(runId)}/cancel`,
        {
          method: 'POST',
          headers: this.buildHeaders(cfg.authToken),
        },
      )
      return response.status === 204 || response.ok
    } catch {
      return false
    }
  }

  async runAgentStream(options: DataAgentRunOptions): Promise<DataAgentRunResult> {
    const cfg = options.configOverride ?? (await this.resolveConfig())
    if (!cfg) {
      const err = new Error(
        'DataAgent service is not configured. Configure DataAgent URL in Studio DataAgent Settings or DATAAGENT_BASE_URL env var.',
      ) as Error & { statusCode?: number }
      err.statusCode = 400
      throw err
    }

    const threadId = toSafeDataAgentId(options.threadId, 'st')
    const runId = toSafeDataAgentId(`run-${crypto.randomUUID().slice(0, 12)}`, 'run')

    const bodyPayload: Record<string, unknown> = {
      threadId,
      runId,
      tools: [],
      context: options.context ?? [],
      forwardedProps: {},
    }

    if (options.answers && Object.keys(options.answers).length > 0) {
      bodyPayload.messages = []
      bodyPayload.answers = options.answers
    } else {
      const content = (options.message ?? '').trim()
      if (!content) {
        throw new Error('Cannot invoke DataAgent with an empty message.')
      }
      bodyPayload.messages = [
        {
          id: toSafeDataAgentId(`msg-${crypto.randomUUID().slice(0, 12)}`, 'msg'),
          role: 'user',
          content,
        },
      ]
    }

    const controller = new AbortController()
    const timeoutHandle = setTimeout(() => {
      controller.abort()
    }, cfg.timeoutMs)

    const onExternalAbort = () => {
      controller.abort()
      void this.cancelRun(runId, cfg)
    }
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutHandle)
        throw new Error('DataAgent run was cancelled.')
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true })
    }

    const toolEventsMap = new Map<string, CopilotToolEvent>()
    const toolEventsOrder: string[] = []
    const toolRawNameById = new Map<string, string>()
    const toolArgsBytesById = new Map<string, number>()
    const toolLastProgressAtById = new Map<string, number>()

    let streamedText = ''
    let snapshotText = ''
    let terminalStatus: 'completed' | 'waiting_for_input' = 'completed'
    let durationMs: number | null = null
    let proposalPayload: Record<string, unknown> | null = null
    let questionsPayload: unknown[] | null = null
    let sandboxSqlPayload: { sql: string; rationale?: string; dialect?: string } | null = null
    let pendingInteractions: DataAgentHumanFeedbackItem[] = []

    const upsertToolEvent = (evt: CopilotToolEvent) => {
      if (!toolEventsMap.has(evt.id)) {
        toolEventsOrder.push(evt.id)
      }
      toolEventsMap.set(evt.id, evt)
    }

    const handleStructuredPayload = (parsed: unknown) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
      const rec = parsed as Record<string, unknown>
      if (rec.kind === 'steward.modeling_proposal' && rec.proposal && typeof rec.proposal === 'object') {
        proposalPayload = rec.proposal as Record<string, unknown>
      } else if (rec.kind === 'steward.modeling_questions' && Array.isArray(rec.questions)) {
        questionsPayload = rec.questions
      } else if (rec.kind === 'steward.sandbox_sql' && typeof rec.sql === 'string' && rec.sql.trim()) {
        sandboxSqlPayload = {
          sql: rec.sql.trim(),
          rationale: typeof rec.rationale === 'string' ? rec.rationale : '',
          dialect: typeof rec.dialect === 'string' ? rec.dialect : 'postgres',
        }
      }
    }

    const processAgUiEvent = (rawEvent: Record<string, unknown>) => {
      const type = String(rawEvent.type ?? '').toUpperCase()
      if (!type) return

      if (type === 'RUN_STARTED') {
        options.onEvent?.({
          type: 'run_started',
          threadId: String(rawEvent.threadId ?? threadId),
          runId: String(rawEvent.runId ?? runId),
        })
        return
      }

      if (type === 'TEXT_MESSAGE_CONTENT') {
        const delta = String(rawEvent.delta ?? '')
        if (delta) {
          streamedText += delta
          options.onEvent?.({ type: 'text_delta', delta })
        }
        return
      }

      if (type === 'REASONING_MESSAGE_CONTENT') {
        const delta = String(rawEvent.delta ?? '')
        if (delta) {
          options.onEvent?.({ type: 'reasoning_delta', delta })
        }
        return
      }

      if (type === 'TOOL_CALL_START') {
        const id = String(rawEvent.toolCallId ?? rawEvent.id ?? `tc-${toolEventsOrder.length + 1}`)
        const rawName = String(rawEvent.toolCallName ?? rawEvent.name ?? 'tool')
        const displayName = shortToolDisplayName(rawName)
        toolRawNameById.set(id, rawName)
        toolArgsBytesById.set(id, 0)
        toolLastProgressAtById.set(id, 0)
        upsertToolEvent({
          id,
          kind: 'tool',
          name: displayName,
          status: 'running',
          summary: 'Preparing tool call…',
        })
        options.onEvent?.({ type: 'tool_start', id, name: displayName })
        return
      }

      if (type === 'TOOL_CALL_ARGS') {
        const id = String(rawEvent.toolCallId ?? rawEvent.id ?? '')
        if (!id) return
        const delta = String(rawEvent.delta ?? '')
        if (!delta) return
        const prevBytes = toolArgsBytesById.get(id) ?? 0
        const nextBytes = prevBytes + delta.length
        toolArgsBytesById.set(id, nextBytes)
        const nowMs = Date.now()
        const lastAt = toolLastProgressAtById.get(id) ?? 0
        if (nowMs - lastAt >= 350 || nextBytes - prevBytes >= 1024) {
          toolLastProgressAtById.set(id, nowMs)
          const rawName = toolRawNameById.get(id) ?? toolEventsMap.get(id)?.name ?? 'tool'
          const displayName = shortToolDisplayName(rawName)
          const kb = (nextBytes / 1024).toFixed(1)
          const summary = `Generating structured payload (${kb} KB)…`
          upsertToolEvent({
            id,
            kind: 'tool',
            name: displayName,
            status: 'running',
            summary,
          })
          options.onEvent?.({ type: 'tool_progress', id, name: displayName, summary })
        }
        return
      }

      if (type === 'TOOL_CALL_RESULT') {
        const id = String(rawEvent.toolCallId ?? rawEvent.id ?? `tc-${toolEventsOrder.length + 1}`)
        const existing = toolEventsMap.get(id)
        const rawName = toolRawNameById.get(id) ?? existing?.name ?? String(rawEvent.name ?? 'tool')
        const displayName = shortToolDisplayName(rawName)
        const contentStr =
          typeof rawEvent.content === 'string'
            ? rawEvent.content
            : JSON.stringify(rawEvent.content ?? '')
        const parsed = tryParseJson(rawEvent.content)
        handleStructuredPayload(parsed)

        const isError =
          Boolean(
            parsed &&
              typeof parsed === 'object' &&
              !Array.isArray(parsed) &&
              ((parsed as Record<string, unknown>).error ||
                (parsed as Record<string, unknown>).isError === true),
          ) || rawEvent.status === 'error'
        const status: 'completed' | 'error' = isError ? 'error' : 'completed'
        const summary = summarizeToolResult(displayName, parsed, contentStr)

        upsertToolEvent({
          id,
          kind: 'tool',
          name: displayName,
          status,
          summary,
        })
        options.onEvent?.({
          type: 'tool_result',
          id,
          name: displayName,
          status,
          summary,
        })
        return
      }

      if (type === 'SUBAGENT_STARTED') {
        const id = String(rawEvent.subagentRunId ?? rawEvent.id ?? `sub-${toolEventsOrder.length + 1}`)
        const name = String(rawEvent.subagentName ?? rawEvent.name ?? 'subagent')
        upsertToolEvent({
          id,
          kind: 'subagent',
          name,
          status: 'running',
          summary: 'Delegated subagent running…',
        })
        options.onEvent?.({ type: 'subagent_start', id, name })
        return
      }

      if (type === 'SUBAGENT_FINISHED' || type === 'SUBAGENT_ERROR') {
        const id = String(rawEvent.subagentRunId ?? rawEvent.id ?? `sub-${toolEventsOrder.length + 1}`)
        const existing = toolEventsMap.get(id)
        const name = String(rawEvent.subagentName ?? rawEvent.name ?? existing?.name ?? 'subagent')
        const status: 'completed' | 'error' = type === 'SUBAGENT_ERROR' ? 'error' : 'completed'
        const summary =
          type === 'SUBAGENT_ERROR'
            ? String(rawEvent.message ?? 'Subagent failed')
            : String(rawEvent.summary ?? `${name} completed`)
        upsertToolEvent({
          id,
          kind: 'subagent',
          name,
          status,
          summary,
        })
        options.onEvent?.({
          type: 'subagent_finish',
          id,
          name,
          status,
          summary,
        })
        return
      }

      if (type === 'CUSTOM' && rawEvent.name === 'human_feedback' && Array.isArray(rawEvent.value)) {
        pendingInteractions = rawEvent.value
          .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
          .map((item) => ({
            interruptId: String(item.interruptId ?? ''),
            message: String(item.message ?? 'Please clarify:'),
            options: Array.isArray(item.options) ? item.options.map(String) : undefined,
            validationError:
              typeof item.validationError === 'string' ? item.validationError : undefined,
          }))
          .filter((item) => Boolean(item.interruptId))
        return
      }

      if (type === 'MESSAGES_SNAPSHOT' && Array.isArray(rawEvent.messages)) {
        // Also inspect tool messages inside snapshot in case structured tool results weren't streamed separately
        for (const msg of rawEvent.messages) {
          if (msg && typeof msg === 'object' && (msg as Record<string, unknown>).role === 'tool') {
            handleStructuredPayload(tryParseJson((msg as Record<string, unknown>).content))
          }
        }
        const extracted = extractAssistantTextFromMessages(rawEvent.messages)
        if (extracted) {
          snapshotText = extracted
        }
        return
      }

      if (type === 'RUN_FINISHED') {
        const meta = (rawEvent.metadata ?? {}) as Record<string, unknown>
        if (meta.status === 'waiting_for_input') {
          terminalStatus = 'waiting_for_input'
        } else {
          terminalStatus = 'completed'
        }
        if (typeof meta.durationMs === 'number') {
          durationMs = meta.durationMs
        }
        return
      }

      if (type === 'RUN_ERROR') {
        const code = String(rawEvent.code ?? 'INTERNAL_ERROR')
        const message = String(rawEvent.message ?? 'DataAgent run failed.')
        const err = new Error(`DataAgent error (${code}): ${message}`) as Error & { code?: string }
        err.code = code
        throw err
      }
    }

    try {
      const response = await this.fetchImpl(`${cfg.baseUrl}/api/v1/runs`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(cfg.authToken, 'text/event-stream'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      })

      if (!response.ok) {
        const errBody = await response.text()
        let msg = `DataAgent returned HTTP ${response.status}`
        try {
          const parsedErr = JSON.parse(errBody) as {
            error?: { code?: string; message?: string }
            message?: string
          }
          if (parsedErr.error?.message) {
            msg = `DataAgent ${parsedErr.error.code ?? response.status}: ${parsedErr.error.message}`
          } else if (parsedErr.message) {
            msg = parsedErr.message
          }
        } catch {
          if (errBody.trim()) msg = `${msg}: ${errBody.slice(0, 220)}`
        }
        const err = new Error(msg) as Error & { statusCode?: number }
        err.statusCode = response.status >= 400 && response.status < 600 ? response.status : 502
        throw err
      }

      const consumeSseLines = (chunkText: string, state: { buffer: string }) => {
        state.buffer += chunkText.replace(/\r\n/g, '\n')
        let idx = state.buffer.indexOf('\n\n')
        while (idx >= 0) {
          const block = state.buffer.slice(0, idx)
          state.buffer = state.buffer.slice(idx + 2)
          const dataLines = block
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
          if (dataLines.length > 0) {
            const payload = dataLines.join('\n').trim()
            if (payload && payload !== '[DONE]') {
              const parsed = JSON.parse(payload) as Record<string, unknown>
              processAgUiEvent(parsed)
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
            consumeSseLines(decoder.decode(value, { stream: true }), sseState)
          }
          const trailing = decoder.decode()
          if (trailing) consumeSseLines(trailing, sseState)
        } finally {
          reader.releaseLock()
        }
      } else {
        const fullText = await response.text()
        consumeSseLines(fullText, sseState)
      }

      // Flush any trailing single-frame SSE block without final blank line
      if (sseState.buffer.trim()) {
        consumeSseLines('\n\n', sseState)
      }

      const finalText = (snapshotText || streamedText).trim()
      const toolEvents = toolEventsOrder.map((id) => toolEventsMap.get(id)!)

      return {
        threadId,
        runId,
        finalText,
        status: terminalStatus,
        durationMs,
        toolEvents,
        proposalPayload,
        questionsPayload,
        sandboxSqlPayload,
        pendingInteractions,
      }
    } finally {
      clearTimeout(timeoutHandle)
      options.signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  async runAgent(options: Omit<DataAgentRunOptions, 'onEvent'>): Promise<DataAgentRunResult> {
    return this.runAgentStream(options)
  }
}
