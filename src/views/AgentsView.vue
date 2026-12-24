<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  HelpCircle,
  Layers,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
} from 'lucide-vue-next'
import { studioApi } from '@/api/studioApi'
import {
  ensureWorkflowTrace,
  getDemoPresetsForWorkspace,
  getFollowUpSuggestions,
  type DemoPromptPreset,
} from '@/api/mock/sandboxFixtures'
import { streamTraceWorkflowEvents } from '@/api/mock/sandboxEngine'
import NewSessionModal, {
  type NewSessionSelection,
} from '@/components/sandbox/NewSessionModal.vue'
import TurnWorkflowDetail from '@/components/sandbox/TurnWorkflowDetail.vue'
import { useOntologyStore } from '@/stores/ontology'
import type {
  RecalledElement,
  ResolvedBindingSummary,
  SandboxClarification,
  SandboxDryRun,
  SandboxLoopIteration,
  SandboxMode,
  SandboxProcessLogEntry,
  SandboxQueryAnalysis,
  SandboxSecurityGuardrail,
  SandboxSession,
  SandboxStreamEvent,
  SandboxTrace,
  SandboxWorkflowStage,
  SqlValidationResult,
} from '@shared'

interface LiveExecutionState {
  traceId: string
  question: string
  mode: SandboxMode
  retrievalSource: string
  stages: SandboxWorkflowStage[]
  logs: SandboxProcessLogEntry[]
  queryAnalysis: SandboxQueryAnalysis | null
  recalled: RecalledElement[]
  bindings: ResolvedBindingSummary | null
  loopIterations: SandboxLoopIteration[]
  currentSql: string
  sqlDialect: string
  guardrail: SandboxSecurityGuardrail | null
  validation: SqlValidationResult | null
  dryRun: SandboxDryRun | null
  isReplay: boolean
}

interface ConversationTurnItem {
  key: string
  turnNumber: number
  question: string
  mode: SandboxMode
  retrievalSource: string
  createdAt: string | null
  isLive: boolean
  isReplay: boolean
  isLatest: boolean
  trace: SandboxTrace | null
  stages: SandboxWorkflowStage[]
  logs: SandboxProcessLogEntry[]
  queryAnalysis: SandboxQueryAnalysis | null
  recalled: RecalledElement[]
  bindings: ResolvedBindingSummary | null
  iterations: SandboxLoopIteration[]
  maxIterations: number
  sqlDialect: string
  currentSql: string
  guardrail: SandboxSecurityGuardrail | null
  validation: SqlValidationResult | null
  dryRun: SandboxDryRun | null
  clarification: SandboxClarification | null
  errorMessage: string | null
  outcome: 'live' | 'success' | 'clarification' | 'error'
  totalDurationMs: number
  assistantSummary: string
  statusBadge: { label: string; cls: string }
}

function createInitialStages(): SandboxWorkflowStage[] {
  return [
    { id: 'queries', label: 'Queries', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'semantic_fetch', label: 'Semantic Fetch', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'loop', label: 'Loop', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'generate_sql', label: 'Generate SQL', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'security_guardrail', label: 'Security Guardrail', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'sql_validation', label: 'SQL Validation', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
    { id: 'dry_run', label: 'Dry Run', status: 'pending', durationMs: 0, summary: 'Waiting…', attempt: 1 },
  ]
}

const ontologyStore = useOntologyStore()

const selectedWorkspaceId = ref('')
const mode = ref<SandboxMode>('draft')
const question = ref('')
const running = ref(false)
const error = ref<string | null>(null)
const sessions = ref<SandboxSession[]>([])
const activeSessionId = ref<string | null>(null)
const focusedTurnKey = ref<string | null>(null)
const showNewSessionModal = ref(false)
const creatingSession = ref(false)
const liveState = ref<LiveExecutionState | null>(null)
const composerInputRef = ref<HTMLInputElement | null>(null)
const threadRef = ref<HTMLElement | null>(null)
const expandedWorkflowTurns = ref<Record<string, boolean>>({})
const showDemoScenariosInChat = ref(false)
const copiedTurnKey = ref<string | null>(null)

let activeAbort: AbortController | null = null

const demoPresets = computed(() => getDemoPresetsForWorkspace(selectedWorkspaceId.value))

const activeSession = computed(
  () => sessions.value.find((s) => s.id === activeSessionId.value) ?? null,
)

function workspaceNameById(wsId: string): string {
  return ontologyStore.workspaces.find((w) => w.id === wsId)?.name ?? wsId
}

function sessionVersionLabel(session: SandboxSession): string {
  if (session.versionLabel) return session.versionLabel
  if (session.mode === 'published') {
    const ws = ontologyStore.workspaces.find((w) => w.id === session.workspaceId)
    if (ws?.activeVersionNumber) return `v${ws.activeVersionNumber}`
    return 'Published'
  }
  return 'Draft'
}

function formatDuration(ms: number): string {
  if (!ms) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`
}

function formatTurnTime(iso: string | null): string {
  if (!iso) return 'Just now'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatCellValue(colName: string, val: unknown): string {
  if (val === null || val === undefined) return '—'
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE'
  if (typeof val === 'number') {
    const lower = colName.toLowerCase()
    if (
      lower.includes('usd') ||
      lower.includes('principal') ||
      lower.includes('amount') ||
      lower.includes('paid') ||
      lower.includes('volume')
    ) {
      return `$${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
    }
    if (lower.includes('pct') || lower.includes('rate')) return `${val}%`
    return val.toLocaleString('en-US')
  }
  return String(val)
}

function resolveTurnOutcome(
  isLive: boolean,
  clarification: SandboxClarification | null,
  guardrail: SandboxSecurityGuardrail | null,
  validation: SqlValidationResult | null,
  dryRun: SandboxDryRun | null,
  errorMessage: string | null,
): 'live' | 'success' | 'clarification' | 'error' {
  if (isLive) return 'live'
  if (clarification) return 'clarification'
  if (
    guardrail?.verdict === 'blocked' ||
    Boolean(errorMessage) ||
    (validation && !validation.valid) ||
    dryRun?.status !== 'executed'
  ) {
    return 'error'
  }
  return 'success'
}

function traceStatusBadge(
  guardrail: SandboxSecurityGuardrail | null,
  validation: SqlValidationResult | null,
  iterations: SandboxLoopIteration[],
  clarification: SandboxClarification | null,
  errorMessage: string | null,
  isLive: boolean,
  isReplay: boolean,
): { label: string; cls: string } {
  if (isLive) {
    return { label: isReplay ? 'Replaying…' : 'Running…', cls: 'status-pill--live' }
  }
  if (clarification) {
    return { label: 'Needs Follow-Up', cls: 'status-pill--clarify' }
  }
  if (guardrail?.verdict === 'blocked') {
    return { label: 'Blocked', cls: 'status-pill--err' }
  }
  if (errorMessage || (validation && !validation.valid)) {
    return { label: 'Error', cls: 'status-pill--err' }
  }
  if (guardrail?.verdict === 'masked' && validation?.valid) {
    return { label: 'PII Masked', cls: 'status-pill--warn' }
  }
  if (iterations.length > 1 && validation?.valid) {
    return { label: 'Auto-Repaired', cls: 'status-pill--warn' }
  }
  if (validation?.valid) {
    return { label: 'Verified', cls: 'status-pill--ok' }
  }
  return { label: 'Issues', cls: 'status-pill--err' }
}

function buildAssistantSummary(
  trace: SandboxTrace | null,
  stages: SandboxWorkflowStage[],
  guardrail: SandboxSecurityGuardrail | null,
  validation: SqlValidationResult | null,
  dryRun: SandboxDryRun | null,
  iterations: SandboxLoopIteration[],
  clarification: SandboxClarification | null,
  errorMessage: string | null,
  isLive: boolean,
): string {
  if (isLive) {
    const active = stages.find((s) => s.status === 'running' || s.status === 'retrying')
    if (active) {
      return `${active.label}: ${active.summary || 'Processing…'}`
    }
    return 'Running 7-stage NL2SQL verification workflow…'
  }
  if (clarification) {
    return clarification.reason
  }
  if (guardrail?.verdict === 'blocked') {
    return (
      guardrail.blockedReason ||
      trace?.agentTrace?.assistantSummary ||
      'Security Guardrail halted execution to protect data governance policies.'
    )
  }
  if (errorMessage) {
    return errorMessage
  }
  if (dryRun?.status === 'executed') {
    const base =
      trace?.agentTrace?.assistantSummary ||
      (iterations.length > 1
        ? `Auto-repaired SQL across ${iterations.length} loop iterations and completed read-only verification.`
        : 'Synthesized, policy-verified, and dry-ran the query cleanly.')
    const rowPart = `${dryRun.returnedRows} preview ${dryRun.returnedRows === 1 ? 'row' : 'rows'} in ${dryRun.executionTimeMs}ms`
    return base.endsWith('.') ? `${base} Returned ${rowPart}.` : `${base} — returned ${rowPart}.`
  }
  if (validation && !validation.valid) {
    return (
      trace?.agentTrace?.assistantSummary ||
      `SQL Validation reported ${validation.diagnostics.length} diagnostic(s). Review the error details below or expand the Stage Pipeline.`
    )
  }
  return trace?.agentTrace?.assistantSummary || 'Completed NL2SQL workflow verification.'
}

function buildTurnFromLive(
  live: LiveExecutionState,
  turnNumber: number,
  isLatest: boolean,
  sourceTrace: SandboxTrace | null,
): ConversationTurnItem {
  const totalDurationMs = live.stages.reduce((sum, s) => sum + s.durationMs, 0)
  return {
    key: live.isReplay ? live.traceId : 'live-new',
    turnNumber,
    question: live.question,
    mode: live.mode,
    retrievalSource: live.retrievalSource,
    createdAt: sourceTrace?.createdAt ?? null,
    isLive: true,
    isReplay: live.isReplay,
    isLatest,
    trace: sourceTrace,
    stages: live.stages,
    logs: live.logs,
    queryAnalysis: live.queryAnalysis,
    recalled: live.recalled,
    bindings: live.bindings,
    iterations: live.loopIterations,
    maxIterations: 3,
    sqlDialect: live.sqlDialect,
    currentSql: live.currentSql,
    guardrail: live.guardrail,
    validation: live.validation,
    dryRun: live.dryRun,
    clarification: null,
    errorMessage: null,
    outcome: 'live',
    totalDurationMs,
    assistantSummary: buildAssistantSummary(
      sourceTrace,
      live.stages,
      live.guardrail,
      live.validation,
      live.dryRun,
      live.loopIterations,
      null,
      null,
      true,
    ),
    statusBadge: traceStatusBadge(
      live.guardrail,
      live.validation,
      live.loopIterations,
      null,
      null,
      true,
      live.isReplay,
    ),
  }
}

const conversationTurns = computed<ConversationTurnItem[]>(() => {
  const sess = activeSession.value
  const traces = sess?.traces ?? []
  const live = liveState.value
  const hasAppendedLive = Boolean(live && !live.isReplay)
  const totalCount = traces.length + (hasAppendedLive ? 1 : 0)

  const items: ConversationTurnItem[] = traces.map((trace, idx) => {
    const turnNumber = idx + 1
    const isLatest = turnNumber === totalCount
    if (live && live.isReplay && live.traceId === trace.id) {
      return buildTurnFromLive(live, turnNumber, isLatest, trace)
    }
    const wf = ensureWorkflowTrace(trace)
    const clarification = wf.clarification ?? null
    const errorMessage = wf.errorMessage ?? null
    return {
      key: trace.id,
      turnNumber,
      question: trace.question,
      mode: trace.mode,
      retrievalSource: trace.retrievalSource,
      createdAt: trace.createdAt,
      isLive: false,
      isReplay: false,
      isLatest,
      trace,
      stages: wf.stages,
      logs: wf.processLogs,
      queryAnalysis: wf.queryAnalysis,
      recalled: trace.stage1Recalled,
      bindings: trace.stage2Bindings,
      iterations: wf.loopIterations,
      maxIterations: wf.maxIterations,
      sqlDialect: wf.sqlDialect,
      currentSql: trace.stage3Sql,
      guardrail: wf.securityGuardrail,
      validation: trace.stage4Validation,
      dryRun: wf.dryRun,
      clarification,
      errorMessage,
      outcome: resolveTurnOutcome(
        false,
        clarification,
        wf.securityGuardrail,
        trace.stage4Validation,
        wf.dryRun,
        errorMessage,
      ),
      totalDurationMs: wf.totalDurationMs,
      assistantSummary: buildAssistantSummary(
        trace,
        wf.stages,
        wf.securityGuardrail,
        trace.stage4Validation,
        wf.dryRun,
        wf.loopIterations,
        clarification,
        errorMessage,
        false,
      ),
      statusBadge: traceStatusBadge(
        wf.securityGuardrail,
        trace.stage4Validation,
        wf.loopIterations,
        clarification,
        errorMessage,
        false,
        false,
      ),
    }
  })

  if (live && !live.isReplay) {
    items.push(buildTurnFromLive(live, traces.length + 1, true, null))
  }

  return items
})

const latestCompletedTrace = computed<SandboxTrace | null>(() => {
  const sess = activeSession.value
  if (!sess || sess.traces.length === 0) return null
  return sess.traces[sess.traces.length - 1]
})

const followUpSuggestions = computed<string[]>(() => {
  const sess = activeSession.value
  if (!sess || running.value || sess.traces.length === 0) return []
  return getFollowUpSuggestions(
    sess.workspaceId,
    latestCompletedTrace.value,
    sess.traces.map((t) => t.question),
  )
})

const isMissingPublishedReleaseError = computed(() =>
  Boolean(error.value && /No SYNCED OpenMetadata release exists/i.test(error.value)),
)

const composerPlaceholder = computed(() => {
  const count = activeSession.value?.traces.length ?? 0
  if (count === 0) {
    return 'Ask a natural-language business question to start this conversation…'
  }
  return `Ask a follow-up question to refine Turn ${count}, filter results, or explore further…`
})

function isTurnWorkflowExpanded(turn: ConversationTurnItem): boolean {
  const explicit = expandedWorkflowTurns.value[turn.key]
  if (explicit !== undefined) return explicit
  return false
}

function toggleTurnWorkflow(turn: ConversationTurnItem): void {
  const current = isTurnWorkflowExpanded(turn)
  expandedWorkflowTurns.value = {
    ...expandedWorkflowTurns.value,
    [turn.key]: !current,
  }
}

async function scrollThreadToBottom(smooth = true): Promise<void> {
  await nextTick()
  const el = threadRef.value
  if (!el) return
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  } else {
    el.scrollTop = el.scrollHeight
  }
}

function jumpToTurn(trace: SandboxTrace): void {
  focusedTurnKey.value = trace.id
  void nextTick(() => {
    const el = document.getElementById(`conv-turn-${trace.id}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

async function copyTurnSql(turn: ConversationTurnItem): Promise<void> {
  if (!turn.currentSql) return
  try {
    await navigator.clipboard.writeText(turn.currentSql)
    copiedTurnKey.value = turn.key
    setTimeout(() => {
      if (copiedTurnKey.value === turn.key) copiedTurnKey.value = null
    }, 1600)
  } catch {
    // ignore clipboard restrictions in headless tests
  }
}

function cancelActiveRun(): void {
  if (activeAbort) {
    activeAbort.abort()
    activeAbort = null
  }
  running.value = false
  liveState.value = null
}

function selectSession(session: SandboxSession): void {
  if (running.value) cancelActiveRun()
  activeSessionId.value = session.id
  selectedWorkspaceId.value = session.workspaceId
  mode.value = session.mode
  error.value = null
  expandedWorkflowTurns.value = {}
  showDemoScenariosInChat.value = false
  if (session.traces.length > 0) {
    focusedTurnKey.value = session.traces[session.traces.length - 1].id
    void scrollThreadToBottom(false)
  } else {
    focusedTurnKey.value = null
  }
}

async function loadSessions(preserveSessionId?: string | null): Promise<void> {
  const wsIds = ontologyStore.workspaces.map((w) => w.id)
  if (wsIds.length === 0) {
    sessions.value = []
    activeSessionId.value = null
    focusedTurnKey.value = null
    return
  }
  try {
    const lists = await Promise.all(
      wsIds.map((id) => studioApi.listSandboxSessions(id).catch(() => [] as SandboxSession[])),
    )
    const merged = lists
      .flat()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    sessions.value = merged
    if (preserveSessionId && merged.some((s) => s.id === preserveSessionId)) {
      const target = merged.find((s) => s.id === preserveSessionId)!
      activeSessionId.value = target.id
      selectedWorkspaceId.value = target.workspaceId
      mode.value = target.mode
      if (target.traces.length > 0) {
        focusedTurnKey.value = target.traces[target.traces.length - 1].id
      } else {
        focusedTurnKey.value = null
      }
    } else if (merged.length > 0) {
      const preferred =
        (selectedWorkspaceId.value
          ? merged.find((s) => s.workspaceId === selectedWorkspaceId.value)
          : null) ?? merged[0]
      selectSession(preferred)
    } else {
      activeSessionId.value = null
      focusedTurnKey.value = null
    }
  } catch {
    sessions.value = []
    activeSessionId.value = null
    focusedTurnKey.value = null
  }
}

function openNewSessionModal(): void {
  if (ontologyStore.workspaces.length === 0) return
  if (!ontologyStore.workspaces.some((w) => w.id === selectedWorkspaceId.value)) {
    selectedWorkspaceId.value = ontologyStore.workspaces[0].id
  }
  error.value = null
  showNewSessionModal.value = true
  void ontologyStore.loadWorkspaces()
}

async function handleCreateNewSession(selection: NewSessionSelection): Promise<void> {
  if (running.value) cancelActiveRun()
  creatingSession.value = true
  error.value = null
  try {
    const created = await studioApi.createSandboxSession({
      workspaceId: selection.workspaceId,
      mode: selection.mode,
      versionId: selection.versionId,
      versionLabel: selection.versionLabel,
    })
    showNewSessionModal.value = false
    sessions.value = [created, ...sessions.value]
    activeSessionId.value = created.id
    selectedWorkspaceId.value = created.workspaceId
    mode.value = created.mode
    focusedTurnKey.value = null
    expandedWorkflowTurns.value = {}
    showDemoScenariosInChat.value = false
    question.value = ''
    await nextTick()
    composerInputRef.value?.focus()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to create a new evaluation session.'
  } finally {
    creatingSession.value = false
  }
}

async function deleteSession(session: SandboxSession): Promise<void> {
  if (running.value && activeSessionId.value === session.id) cancelActiveRun()
  try {
    await studioApi.deleteSandboxSession(session.workspaceId, session.id)
    sessions.value = sessions.value.filter((s) => s.id !== session.id)
    if (activeSessionId.value === session.id) {
      if (sessions.value.length > 0) {
        selectSession(sessions.value[0])
      } else {
        activeSessionId.value = null
        focusedTurnKey.value = null
      }
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to delete session.'
  }
}

function handleStreamEvent(ev: SandboxStreamEvent): void {
  if (!liveState.value) return
  const live = liveState.value

  switch (ev.type) {
    case 'run_started':
      live.traceId = live.isReplay ? live.traceId : ev.traceId
      live.retrievalSource = ev.retrievalSource
      break
    case 'stage_update': {
      const idx = live.stages.findIndex((s) => s.id === ev.stage.id)
      if (idx >= 0) {
        live.stages.splice(idx, 1, { ...ev.stage })
      }
      break
    }
    case 'log_entry':
      if (!live.logs.some((l) => l.id === ev.entry.id)) {
        live.logs.push(ev.entry)
      }
      break
    case 'query_analyzed':
      live.queryAnalysis = ev.queryAnalysis
      break
    case 'semantic_fetched':
      live.recalled = ev.recalled
      live.bindings = ev.bindings
      break
    case 'iteration_update': {
      const idx = live.loopIterations.findIndex((i) => i.iteration === ev.iteration.iteration)
      if (idx >= 0) live.loopIterations.splice(idx, 1, ev.iteration)
      else live.loopIterations.push(ev.iteration)
      break
    }
    case 'sql_generated':
      live.currentSql = ev.sql
      live.sqlDialect = ev.dialect
      break
    case 'guardrail_evaluated':
      live.guardrail = ev.guardrail
      break
    case 'sql_validated':
      live.validation = ev.validation
      break
    case 'dry_run_completed':
      live.dryRun = ev.dryRun
      break
    case 'error':
      error.value = ev.message
      break
    case 'run_completed':
      break
  }
}

async function runQuery(overrideQuestion?: string, overrideMode?: SandboxMode): Promise<void> {
  const promptText = (overrideQuestion ?? question.value).trim()
  if (!selectedWorkspaceId.value || !promptText || running.value) return

  if (overrideMode) mode.value = overrideMode
  question.value = ''
  error.value = null
  showDemoScenariosInChat.value = false

  // Ensure there is an active session before running
  if (!activeSessionId.value) {
    const created = await studioApi.createSandboxSession({
      workspaceId: selectedWorkspaceId.value,
      mode: mode.value,
    })
    sessions.value = [created, ...sessions.value]
    activeSessionId.value = created.id
  }

  // Collapse older turns' pipelines so the new streaming turn is the clear focal point
  if (activeSession.value) {
    const nextExpanded: Record<string, boolean> = {}
    for (const tr of activeSession.value.traces) {
      nextExpanded[tr.id] = false
    }
    expandedWorkflowTurns.value = nextExpanded
  }

  const targetWorkspaceId = activeSession.value?.workspaceId || selectedWorkspaceId.value
  const targetSessionId = activeSessionId.value!
  const targetVersionId = activeSession.value?.versionId ?? null
  const ctrl = new AbortController()
  activeAbort = ctrl
  running.value = true
  focusedTurnKey.value = 'live-new'

  liveState.value = {
    traceId: 'pending',
    question: promptText,
    mode: mode.value,
    retrievalSource:
      mode.value === 'published'
        ? `OpenMetadata Published (${activeSession.value ? sessionVersionLabel(activeSession.value) : 'Published'})`
        : `Studio Draft (${workspaceNameById(targetWorkspaceId)})`,
    stages: createInitialStages(),
    logs: [],
    queryAnalysis: null,
    recalled: [],
    bindings: null,
    loopIterations: [],
    currentSql: '',
    sqlDialect: 'PostgreSQL',
    guardrail: null,
    validation: null,
    dryRun: null,
    isReplay: false,
  }

  void scrollThreadToBottom(true)

  try {
    const completed = await studioApi.streamSandboxQuery(
      {
        workspaceId: targetWorkspaceId,
        sessionId: targetSessionId,
        mode: mode.value,
        versionId: targetVersionId,
        question: promptText,
      },
      handleStreamEvent,
      ctrl.signal,
    )

    if (completed) {
      await loadSessions(targetSessionId)
      focusedTurnKey.value = completed.id
      void scrollThreadToBottom(true)
    }
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') {
      error.value = err instanceof Error ? err.message : 'Failed to run NL2SQL verification.'
      question.value = promptText
    }
  } finally {
    if (activeAbort === ctrl) activeAbort = null
    running.value = false
    liveState.value = null
  }
}

async function replayTurn(trace: SandboxTrace): Promise<void> {
  if (running.value) return

  error.value = null
  focusedTurnKey.value = trace.id
  expandedWorkflowTurns.value = {
    ...expandedWorkflowTurns.value,
    [trace.id]: true,
  }

  const ctrl = new AbortController()
  activeAbort = ctrl
  running.value = true

  const hydratedTrace: SandboxTrace = {
    ...trace,
    workflow: ensureWorkflowTrace(trace),
  }

  liveState.value = {
    traceId: trace.id,
    question: trace.question,
    mode: trace.mode,
    retrievalSource: trace.retrievalSource,
    stages: createInitialStages(),
    logs: [],
    queryAnalysis: null,
    recalled: [],
    bindings: null,
    loopIterations: [],
    currentSql: '',
    sqlDialect: hydratedTrace.workflow!.sqlDialect,
    guardrail: null,
    validation: null,
    dryRun: null,
    isReplay: true,
  }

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
    await streamTraceWorkflowEvents(hydratedTrace, handleStreamEvent, wait, ctrl.signal, 1)
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') {
      error.value = err instanceof Error ? err.message : 'Replay interrupted.'
    }
  } finally {
    if (activeAbort === ctrl) activeAbort = null
    running.value = false
    liveState.value = null
  }
}

function runDemoPreset(preset: DemoPromptPreset): void {
  void runQuery(preset.question, activeSession.value?.mode ?? preset.recommendedMode)
}

function runFollowUp(prompt: string): void {
  void runQuery(prompt, activeSession.value?.mode ?? mode.value)
}

function switchToDraftAndRetry(): void {
  mode.value = 'draft'
  error.value = null
  if (question.value.trim()) {
    void runQuery(question.value.trim(), 'draft')
  }
}

function sessionStatusBadge(session: SandboxSession): { label: string; cls: string } {
  if (session.traces.length === 0) return { label: 'New', cls: 'status-pill--neutral' }
  const latest = session.traces[session.traces.length - 1]
  const wf = ensureWorkflowTrace(latest)
  if (wf.clarification) {
    return { label: 'Needs Follow-Up', cls: 'status-pill--clarify' }
  }
  if (wf.securityGuardrail.verdict === 'blocked') {
    return { label: 'Blocked', cls: 'status-pill--err' }
  }
  if (wf.errorMessage || !latest.stage4Validation.valid) {
    return { label: 'Error', cls: 'status-pill--err' }
  }
  if (wf.loopIterations.length > 1 && latest.stage4Validation.valid) {
    return { label: 'Auto-Repaired', cls: 'status-pill--warn' }
  }
  if (latest.stage4Validation.valid) {
    return { label: 'Verified', cls: 'status-pill--ok' }
  }
  return { label: 'Issues', cls: 'status-pill--err' }
}

onMounted(async () => {
  await ontologyStore.loadWorkspaces()
  const preferredId = ontologyStore.activeWorkspace?.id
  const validPreferred =
    preferredId && ontologyStore.workspaces.some((w) => w.id === preferredId)
      ? preferredId
      : null
  if (!selectedWorkspaceId.value || !ontologyStore.workspaces.some((w) => w.id === selectedWorkspaceId.value)) {
    selectedWorkspaceId.value = validPreferred ?? ontologyStore.workspaces[0]?.id ?? ''
  }
  await loadSessions()
})

onBeforeUnmount(() => {
  cancelActiveRun()
})
</script>

<template>
  <section class="sandbox-view">
    <div class="sandbox-grid">
      <!-- Left Sidebar: Evaluation Sessions -->
      <aside class="panel sessions-pane" aria-label="Evaluation sessions">
        <header class="pane-head">
          <div class="pane-head__title">
            <MessageSquare :size="14" />
            <h3>Sessions ({{ sessions.length }})</h3>
          </div>
          <button
            type="button"
            class="new-session-btn"
            :disabled="ontologyStore.workspaces.length === 0"
            @click="openNewSessionModal"
          >
            <Plus :size="13" />
            New Session
          </button>
        </header>

        <div class="sessions-list">
          <div v-if="sessions.length === 0" class="empty-sessions">
            <MessageSquarePlus :size="20" class="empty-sessions__icon" />
            <p class="empty-hint">No sessions yet.</p>
          </div>

          <div
            v-for="sess in sessions"
            :key="sess.id"
            class="session-row"
            :class="{ 'is-selected': activeSessionId === sess.id }"
            role="button"
            tabindex="0"
            @click="selectSession(sess)"
            @keydown.enter.prevent="selectSession(sess)"
          >
            <div class="session-row__top">
              <span class="ws-pill" :title="workspaceNameById(sess.workspaceId)">
                <Layers :size="10" />
                {{ workspaceNameById(sess.workspaceId) }}
              </span>
              <span
                class="ver-pill"
                :class="sess.mode === 'published' ? 'ver-pill--published' : 'ver-pill--draft'"
              >
                {{ sessionVersionLabel(sess) }}
              </span>
              <span class="status-pill" :class="sessionStatusBadge(sess).cls">
                {{ sessionStatusBadge(sess).label }}
              </span>
              <button
                type="button"
                class="session-del-btn"
                title="Delete session"
                aria-label="Delete session"
                @click.stop="deleteSession(sess)"
              >
                <Trash2 :size="12" />
              </button>
            </div>

            <p class="session-title">{{ sess.title }}</p>

            <div class="session-row__meta">
              <span class="turn-count">
                {{ sess.traces.length }} {{ sess.traces.length === 1 ? 'turn' : 'turns' }}
              </span>
              <span v-for="tag in sess.tags.slice(0, 2)" :key="tag" class="session-tag">
                {{ tag }}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <!-- Right Main Multi-Turn Conversation Workbench -->
      <div class="trace-pane">
        <!-- Minimal empty state before user starts a session -->
        <div v-if="!activeSession" class="no-session-empty panel">
          <MessageSquarePlus :size="24" class="no-session-empty__icon" />
          <p class="no-session-empty__title">Start asking data</p>
          <p class="no-session-empty__sub">
            Click New Session to choose a workspace and version, then explore your data across multi-turn conversations.
          </p>
          <button
            type="button"
            class="btn-primary no-session-empty__btn"
            :disabled="ontologyStore.workspaces.length === 0"
            @click="openNewSessionModal"
          >
            <Plus :size="14" />
            New Session
          </button>
        </div>

        <template v-else>
          <!-- Pinned Session Header -->
          <header class="session-bar panel">
            <div class="session-bar__left">
              <strong class="session-bar__title">{{ activeSession.title }}</strong>
              <span class="ws-pill">
                <Layers :size="11" />
                {{ workspaceNameById(activeSession.workspaceId) }}
              </span>
              <span
                class="ver-pill"
                :class="activeSession.mode === 'published' ? 'ver-pill--published' : 'ver-pill--draft'"
              >
                {{ sessionVersionLabel(activeSession) }}
              </span>
              <span class="session-bar__count">
                {{ conversationTurns.length }}
                {{ conversationTurns.length === 1 ? 'turn' : 'turns' }}
              </span>
            </div>

            <div class="session-bar__right">
              <div
                v-if="activeSession.traces.length > 1"
                class="turn-tabs"
                role="navigation"
                aria-label="Conversation turns"
              >
                <button
                  v-for="(tr, idx) in activeSession.traces"
                  :key="tr.id"
                  type="button"
                  class="turn-tab"
                  :class="{ 'is-active': focusedTurnKey === tr.id }"
                  :title="tr.question"
                  @click="jumpToTurn(tr)"
                >
                  <span
                    class="turn-dot"
                    :class="
                      ensureWorkflowTrace(tr).clarification
                        ? 'is-clarify'
                        : ensureWorkflowTrace(tr).securityGuardrail.verdict === 'blocked'
                          ? 'is-blocked'
                          : tr.stage4Validation.valid
                            ? 'is-ok'
                            : 'is-err'
                    "
                  />
                  Turn {{ idx + 1 }}
                </button>
              </div>
            </div>
          </header>

          <!-- Scrollable Multi-Turn Conversation Thread -->
          <div
            ref="threadRef"
            class="conversation-thread"
            role="log"
            aria-label="Ask Data conversation history"
          >
            <!-- Empty state inside a brand-new session -->
            <div v-if="conversationTurns.length === 0" class="thread-empty">
              <div class="thread-empty__icon">
                <Bot :size="22" />
              </div>
              <h4 class="thread-empty__title">Ask Data — Multi-Turn Conversation</h4>
              <p class="thread-empty__sub">
                Ask a natural-language question below to generate and verify SQL, then continue following up in the same session to refine filters, drill down, or inspect previous turns.
              </p>
            </div>

            <!-- Chronological Turns: Turn 1 -> Turn 2 -> ... -> Turn N -->
            <article
              v-for="turn in conversationTurns"
              :id="`conv-turn-${turn.key}`"
              :key="turn.key"
              class="conv-turn"
              :class="{ 'is-focused': focusedTurnKey === turn.key }"
            >
              <!-- User Turn Bubble -->
              <div class="msg-row msg-row--user">
                <div class="user-bubble">
                  <div class="user-bubble__meta">
                    <span class="turn-badge">Turn {{ turn.turnNumber }}</span>
                    <span v-if="turn.turnNumber > 1" class="followup-pill">
                      <CornerDownRight :size="10" />
                      Follow-up
                    </span>
                    <span v-if="turn.createdAt" class="msg-time">{{ formatTurnTime(turn.createdAt) }}</span>
                  </div>
                  <p class="user-bubble__text">{{ turn.question }}</p>
                </div>
                <span class="msg-avatar msg-avatar--user" aria-hidden="true">
                  <User :size="14" />
                </span>
              </div>

              <!-- Assistant Response + Per-Turn 7-Stage Workflow -->
              <div class="msg-row msg-row--assistant">
                <span
                  class="msg-avatar msg-avatar--assistant"
                  :class="{ 'is-live': turn.isLive }"
                  aria-hidden="true"
                >
                  <Loader2 v-if="turn.isLive" :size="14" class="spin" />
                  <Bot v-else :size="14" />
                </span>

                <div class="assistant-card panel">
                  <div class="assistant-card__head">
                    <strong class="assistant-name">DataAgent</strong>
                    <span class="mode-pill" :class="`mode-pill--${turn.mode}`">
                      {{ turn.retrievalSource }}
                    </span>
                    <span class="status-pill" :class="turn.statusBadge.cls">
                      {{ turn.statusBadge.label }}
                    </span>
                    <span class="dur-chip">{{ formatDuration(turn.totalDurationMs) }}</span>
                    <button
                      v-if="turn.trace && !running"
                      type="button"
                      class="replay-btn"
                      @click="replayTurn(turn.trace)"
                    >
                      <RotateCcw :size="11" />
                      Replay
                    </button>
                  </div>

                  <p v-if="turn.queryAnalysis?.followUpContext" class="turn-context-banner">
                    <Sparkles :size="11" />
                    {{ turn.queryAnalysis.followUpContext }}
                  </p>

                  <p class="assistant-summary" :class="{ 'is-live': turn.isLive }">
                    {{ turn.assistantSummary }}
                  </p>

                  <!-- Final Outcome Panel (Always visible even when Stage Pipeline is collapsed) -->
                  <div
                    v-if="turn.outcome === 'success' && turn.dryRun"
                    class="result-panel result-panel--success"
                  >
                    <div class="result-panel__head">
                      <div class="result-panel__title">
                        <CheckCircle2 :size="14" class="result-icon--ok" />
                        <strong>Execution Result · Dry Run</strong>
                        <span class="result-meta-chip">
                          {{ turn.dryRun.returnedRows }}
                          {{ turn.dryRun.returnedRows === 1 ? 'row' : 'rows' }}
                        </span>
                        <span class="result-meta-chip">{{ turn.dryRun.executionTimeMs }}ms</span>
                        <span class="result-meta-chip result-meta-chip--engine">
                          {{ turn.dryRun.engine }}
                        </span>
                      </div>
                      <span
                        v-if="turn.dryRun.maskedColumns.length > 0"
                        class="result-masked-pill"
                      >
                        <ShieldCheck :size="12" />
                        PII Masked: {{ turn.dryRun.maskedColumns.join(', ') }}
                      </span>
                    </div>

                    <div v-if="turn.dryRun.previewRows.length > 0" class="result-table-wrap">
                      <table class="preview-table result-preview-table">
                        <thead>
                          <tr>
                            <th v-for="col in turn.dryRun.columns" :key="col">{{ col }}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="(row, rIdx) in turn.dryRun.previewRows" :key="rIdx">
                            <td v-for="col in turn.dryRun.columns" :key="col">
                              {{ formatCellValue(col, row[col]) }}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p v-else class="result-empty-rows">
                      Query executed cleanly with 0 rows returned.
                    </p>

                    <p v-if="turn.dryRun.note" class="result-panel__note">
                      {{ turn.dryRun.note }}
                    </p>
                  </div>

                  <div
                    v-else-if="turn.outcome === 'clarification' && turn.clarification"
                    class="result-panel result-panel--clarify"
                  >
                    <div class="result-panel__head">
                      <div class="result-panel__title">
                        <HelpCircle :size="14" class="result-icon--clarify" />
                        <strong>More Information Needed — Please Follow Up</strong>
                      </div>
                    </div>

                    <ul
                      v-if="turn.clarification.questions.length > 0"
                      class="clarify-questions"
                    >
                      <li v-for="(q, idx) in turn.clarification.questions" :key="idx">
                        {{ q }}
                      </li>
                    </ul>

                    <div
                      v-if="turn.clarification.suggestedReplies.length > 0"
                      class="clarify-replies"
                    >
                      <span class="clarify-replies__label">
                        Choose a follow-up option or type your clarification below:
                      </span>
                      <div class="clarify-replies__list">
                        <button
                          v-for="reply in turn.clarification.suggestedReplies"
                          :key="reply"
                          type="button"
                          class="clarify-reply-btn"
                          :disabled="running"
                          @click="runFollowUp(reply)"
                        >
                          <CornerDownRight :size="12" />
                          <span>{{ reply }}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div
                    v-else-if="turn.outcome === 'error'"
                    class="result-panel result-panel--error"
                    role="alert"
                  >
                    <div class="result-panel__head">
                      <div class="result-panel__title">
                        <component
                          :is="turn.guardrail?.verdict === 'blocked' ? ShieldAlert : AlertCircle"
                          :size="14"
                          class="result-icon--err"
                        />
                        <strong>
                          {{
                            turn.guardrail?.verdict === 'blocked'
                              ? 'Execution Blocked by Security Guardrail'
                              : 'Execution Error — Unable to Complete Query'
                          }}
                        </strong>
                      </div>
                    </div>

                    <p class="result-error-msg">
                      {{
                        turn.guardrail?.blockedReason ||
                        turn.errorMessage ||
                        turn.dryRun?.note ||
                        'The query could not be executed. Please refine your request or inspect the Stage Pipeline for details.'
                      }}
                    </p>

                    <ul
                      v-if="
                        turn.guardrail?.verdict === 'blocked' &&
                        turn.guardrail.rules.some((r) => r.status === 'blocked')
                      "
                      class="result-error-list"
                    >
                      <li
                        v-for="rule in turn.guardrail.rules.filter((r) => r.status === 'blocked')"
                        :key="rule.id"
                      >
                        <strong>{{ rule.ruleName }}:</strong> {{ rule.detail }}
                      </li>
                    </ul>
                    <ul
                      v-else-if="turn.validation && turn.validation.diagnostics.length > 0"
                      class="result-error-list"
                    >
                      <li v-for="(diag, idx) in turn.validation.diagnostics" :key="idx">
                        <strong>{{ diag.code }}:</strong> {{ diag.message }}
                        <span v-if="diag.suggestion" class="result-error-suggestion">
                          — {{ diag.suggestion }}
                        </span>
                      </li>
                    </ul>

                    <p class="result-error-followup-hint">
                      Follow up below with a revised request, or pick one of the safe alternatives.
                    </p>
                  </div>

                  <!-- Compact Summary Metrics & Workflow Trace Toggle (Collapsed by default) -->
                  <div class="assistant-toolbar">
                    <button
                      type="button"
                      class="workflow-toggle-btn"
                      :aria-expanded="isTurnWorkflowExpanded(turn)"
                      @click="toggleTurnWorkflow(turn)"
                    >
                      <component
                        :is="isTurnWorkflowExpanded(turn) ? ChevronDown : ChevronRight"
                        :size="13"
                      />
                      <span>
                        {{
                          isTurnWorkflowExpanded(turn)
                            ? 'Hide 7-Stage Pipeline'
                            : 'Inspect 7-Stage Pipeline'
                        }}
                      </span>
                      <span class="mini-stage-dots" aria-hidden="true">
                        <span
                          v-for="st in turn.stages"
                          :key="st.id"
                          class="mini-dot"
                          :class="`mini-dot--${st.status}`"
                          :title="`${st.label}: ${st.status}`"
                        />
                      </span>
                    </button>

                    <div class="toolbar-facts">
                      <span v-if="turn.dryRun?.status === 'executed'" class="fact-pill fact-pill--ok">
                        {{ turn.dryRun.returnedRows }} preview rows
                      </span>
                      <span v-if="turn.iterations.length > 1" class="fact-pill fact-pill--warn">
                        {{ turn.iterations.length }} loop passes
                      </span>
                      <button
                        v-if="turn.currentSql && !turn.isLive"
                        type="button"
                        class="inline-copy-btn"
                        @click="copyTurnSql(turn)"
                      >
                        <Check v-if="copiedTurnKey === turn.key" :size="11" />
                        <Copy v-else :size="11" />
                        {{ copiedTurnKey === turn.key ? 'Copied SQL' : 'Copy SQL' }}
                      </button>
                    </div>
                  </div>

                  <!-- Per-Turn Expandable 7-Stage Workflow Detail -->
                  <div v-if="isTurnWorkflowExpanded(turn)" class="turn-workflow-wrap">
                    <TurnWorkflowDetail
                      :turn-key="turn.key"
                      :is-primary-turn="turn.isLatest"
                      :stages="turn.stages"
                      :logs="turn.logs"
                      :query-analysis="turn.queryAnalysis"
                      :recalled="turn.recalled"
                      :bindings="turn.bindings"
                      :iterations="turn.iterations"
                      :max-iterations="turn.maxIterations"
                      :sql-dialect="turn.sqlDialect"
                      :current-sql="turn.currentSql"
                      :guardrail="turn.guardrail"
                      :validation="turn.validation"
                      :dry-run="turn.dryRun"
                      :total-duration-ms="turn.totalDurationMs"
                      :running="turn.isLive"
                    />
                  </div>
                </div>
              </div>

              <!-- Contextual Follow-up Suggestions beneath the Latest Completed Turn -->
              <div
                v-if="turn.isLatest && !running && followUpSuggestions.length > 0"
                class="followup-suggestions"
              >
                <span class="followup-suggestions__label">
                  <Sparkles :size="11" />
                  Follow up on Turn {{ turn.turnNumber }}:
                </span>
                <div class="followup-chips">
                  <button
                    v-for="prompt in followUpSuggestions"
                    :key="prompt"
                    type="button"
                    class="followup-chip"
                    @click="runFollowUp(prompt)"
                  >
                    <CornerDownRight :size="11" />
                    <span>{{ prompt }}</span>
                  </button>
                </div>
              </div>
            </article>
          </div>

          <!-- Pinned Bottom Multi-Turn Composer -->
          <form class="composer panel" @submit.prevent="runQuery()">
            <div v-if="activeSession.traces.length > 0" class="composer-context-bar">
              <span class="composer-context-hint">
                <CornerDownRight :size="12" />
                Continuing multi-turn conversation · Turn {{ activeSession.traces.length + 1 }} inherits context from Turn {{ activeSession.traces.length }}
              </span>
              <button
                type="button"
                class="scenarios-toggle-btn"
                @click="showDemoScenariosInChat = !showDemoScenariosInChat"
              >
                {{ showDemoScenariosInChat ? 'Hide Demo Scenarios' : 'Demo Scenarios' }}
              </button>
            </div>

            <div v-if="error" class="err-banner" role="alert">
              <AlertCircle :size="14" />
              <span>{{ error }}</span>
              <button
                v-if="isMissingPublishedReleaseError"
                type="button"
                class="err-action-btn"
                @click="switchToDraftAndRetry"
              >
                Switch to Studio Draft
              </button>
            </div>

            <div class="composer-row">
              <input
                ref="composerInputRef"
                v-model="question"
                class="composer-input"
                :placeholder="composerPlaceholder"
                :disabled="!selectedWorkspaceId || running"
              />
              <button
                v-if="running"
                type="button"
                class="stop-btn"
                @click="cancelActiveRun"
              >
                <Square :size="13" />
                Stop
              </button>
              <button
                v-else
                type="submit"
                class="btn-primary run-btn"
                :disabled="!selectedWorkspaceId || !question.trim()"
              >
                <Send :size="13" />
                {{ activeSession.traces.length > 0 ? 'Send Follow-Up' : 'Ask Data' }}
              </button>
            </div>

            <div
              v-if="activeSession.traces.length === 0 || showDemoScenariosInChat"
              class="sample-row"
            >
              <span class="sample-label">Demo Scenarios:</span>
              <button
                v-for="preset in demoPresets"
                :key="preset.id"
                type="button"
                class="sample-chip"
                :class="`sample-chip--${preset.tone}`"
                :disabled="running"
                @click="runDemoPreset(preset)"
              >
                <span class="chip-badge">{{ preset.badge }}</span>
                {{ preset.label }}
              </button>
            </div>
          </form>
        </template>
      </div>
    </div>

    <NewSessionModal
      v-if="showNewSessionModal"
      :workspaces="ontologyStore.workspaces"
      :initial-workspace-id="selectedWorkspaceId"
      :creating="creatingSession"
      @close="showNewSessionModal = false"
      @confirm="handleCreateNewSession"
    />
  </section>
</template>

<style scoped>
.sandbox-view {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

/* Main two-column workbench */
.sandbox-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 292px minmax(0, 1fr);
  gap: 12px;
}

.sessions-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.pane-head {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.pane-head__title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pane-head h3 {
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
}

.new-session-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid #c7d2fe;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.new-session-btn:hover:not(:disabled) {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.sessions-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.empty-sessions {
  padding: 28px 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.empty-sessions__icon {
  color: var(--accent);
}

.no-session-empty {
  flex: 1;
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px 24px;
  text-align: center;
}

.no-session-empty__icon {
  color: var(--accent);
}

.no-session-empty__title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
}

.no-session-empty__sub {
  font-size: 12.5px;
  color: var(--text-muted);
  max-width: 440px;
  margin-bottom: 6px;
}

.no-session-empty__btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.session-row {
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.session-row:hover {
  border-color: #c7d2fe;
}

.session-row.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.session-row__top {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.ws-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 150px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ver-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.ver-pill--published {
  background: #ecfeff;
  color: #0e7490;
}

.ver-pill--draft {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.session-del-btn {
  opacity: 0;
  border: none;
  background: transparent;
  color: var(--text-subtle);
  padding: 2px;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
  transition: opacity 0.15s ease, color 0.15s ease;
}

.session-row:hover .session-del-btn,
.session-row.is-selected .session-del-btn {
  opacity: 1;
}

.session-del-btn:hover {
  color: var(--danger);
  background: var(--danger-soft);
}

.session-title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.session-row__meta {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.turn-count {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.session-tag {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 600;
}

/* Right main chat pane: Pinned Header + Scrollable Conversation Thread + Pinned Bottom Composer */
.trace-pane {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.session-bar {
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.session-bar__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.session-bar__title {
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  max-width: 360px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-bar__count {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
}

.session-bar__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.turn-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 2px;
  border-radius: 8px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  max-width: 100%;
  overflow-x: auto;
}

.turn-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font-size: 11px;
  font-weight: 650;
  color: var(--text-muted);
  white-space: nowrap;
}

.turn-tab:hover {
  color: var(--accent-strong);
}

.turn-tab.is-active {
  background: #fff;
  color: var(--accent-strong);
  box-shadow: var(--shadow-xs);
}

.turn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.turn-dot.is-ok {
  background: var(--success);
}

.turn-dot.is-clarify {
  background: #f59e0b;
}

.turn-dot.is-blocked,
.turn-dot.is-err {
  background: var(--danger);
}

/* Conversation Thread */
.conversation-thread {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 4px 4px 12px 2px;
}

.thread-empty {
  margin: auto;
  max-width: 520px;
  padding: 36px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.thread-empty__icon {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  display: inline-grid;
  place-items: center;
  background: var(--accent-soft);
  color: var(--accent);
}

.thread-empty__title {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--text);
}

.thread-empty__sub {
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.55;
}

.conv-turn {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.msg-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.msg-row--user {
  justify-content: flex-end;
}

.msg-row--assistant {
  justify-content: flex-start;
}

.msg-avatar {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  margin-top: 2px;
}

.msg-avatar--user {
  background: var(--accent);
  color: #fff;
}

.msg-avatar--assistant {
  background: var(--accent-soft);
  color: var(--accent-strong);
  border: 1px solid #c7d2fe;
}

.msg-avatar--assistant.is-live {
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.user-bubble {
  max-width: min(760px, 84%);
  padding: 10px 14px;
  border-radius: 14px 14px 4px 14px;
  background: linear-gradient(135deg, #4f46e5 0%, #4338ca 100%);
  color: #fff;
  box-shadow: 0 6px 18px -10px rgba(79, 70, 229, 0.55);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.user-bubble__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  opacity: 0.9;
}

.turn-badge {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.2);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.followup-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.16);
  font-weight: 600;
}

.msg-time {
  margin-left: auto;
  font-size: 10px;
  opacity: 0.8;
}

.user-bubble__text {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  word-break: break-word;
}

.assistant-card {
  flex: 1;
  min-width: 0;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.conv-turn.is-focused .assistant-card {
  border-color: #c7d2fe;
}

.assistant-card__head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.assistant-name {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text);
}

.dur-chip {
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-muted);
  font-size: 10.5px;
  font-family: var(--font-mono);
  font-weight: 600;
}

.replay-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: #fff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 650;
}

.replay-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
  background: var(--accent-soft);
}

.turn-context-banner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 600;
  align-self: flex-start;
}

.assistant-summary {
  font-size: 13px;
  color: var(--text);
  line-height: 1.55;
}

.assistant-summary.is-live {
  color: var(--accent-strong);
  font-weight: 600;
}

/* Final Outcome Panels (Dry-Run Result / Clarification / Error) */
.result-panel {
  border-radius: 10px;
  border: 1px solid var(--border);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.result-panel--success {
  border-color: #bbf7d0;
  background: linear-gradient(180deg, rgba(240, 253, 244, 0.72) 0%, #ffffff 68%);
}

.result-panel--clarify {
  border-color: #fde68a;
  background: linear-gradient(180deg, rgba(255, 251, 235, 0.85) 0%, #ffffff 78%);
}

.result-panel--error {
  border-color: #fecaca;
  background: linear-gradient(180deg, rgba(254, 242, 242, 0.85) 0%, #ffffff 78%);
}

.result-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.result-panel__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text);
}

.result-icon--ok {
  color: var(--success);
  flex-shrink: 0;
}

.result-icon--clarify {
  color: #d97706;
  flex-shrink: 0;
}

.result-icon--err {
  color: var(--danger);
  flex-shrink: 0;
}

.result-meta-chip {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 650;
  font-family: var(--font-mono);
}

.result-meta-chip--engine {
  font-family: var(--font-sans);
  font-weight: 600;
  color: var(--text-muted);
}

.result-masked-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: #ecfeff;
  border: 1px solid #a5f3fc;
  color: #0e7490;
  font-size: 10.5px;
  font-weight: 650;
}

.result-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
}

.result-preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.result-preview-table th {
  text-align: left;
  padding: 7px 10px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  font-family: var(--font-mono);
  white-space: nowrap;
}

.result-preview-table td {
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.result-preview-table tbody tr:last-child td {
  border-bottom: none;
}

.result-preview-table tbody tr:hover td {
  background: #f8faff;
}

.result-empty-rows {
  font-size: 12px;
  color: var(--text-muted);
}

.result-panel__note {
  font-size: 11.5px;
  color: var(--text-muted);
}

.clarify-questions {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
  color: var(--text);
  line-height: 1.5;
}

.clarify-replies {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px dashed #fde68a;
}

.clarify-replies__label {
  font-size: 11px;
  font-weight: 650;
  color: #92400e;
}

.clarify-replies__list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.clarify-reply-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  padding: 6px 11px;
  border: 1px solid #fcd34d;
  border-radius: 9px;
  background: #fff;
  color: #92400e;
  font-size: 12px;
  font-weight: 600;
  text-align: left;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.clarify-reply-btn:hover:not(:disabled) {
  background: #fef3c7;
  border-color: #f59e0b;
}

.result-error-msg {
  font-size: 12.5px;
  color: #991b1b;
  line-height: 1.5;
}

.result-error-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-secondary);
}

.result-error-suggestion {
  color: var(--text-muted);
}

.result-error-followup-hint {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.assistant-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 6px;
  border-top: 1px solid var(--border);
}

.workflow-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-soft);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 650;
}

.workflow-toggle-btn:hover {
  border-color: #a5b4fc;
  color: var(--accent-strong);
  background: #fff;
}

.mini-stage-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 2px;
}

.mini-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--border-strong);
}

.mini-dot--completed {
  background: var(--success);
}

.mini-dot--running {
  background: var(--accent);
}

.mini-dot--warning,
.mini-dot--retrying {
  background: #f59e0b;
}

.mini-dot--blocked,
.mini-dot--failed {
  background: var(--danger);
}

.toolbar-facts {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.fact-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 650;
}

.fact-pill--ok {
  background: var(--success-soft);
  color: var(--success);
}

.fact-pill--warn {
  background: #fef3c7;
  color: #b45309;
}

.inline-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: #fff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.inline-copy-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
}

.turn-workflow-wrap {
  margin-top: 2px;
}

/* Follow-up Suggestions */
.followup-suggestions {
  margin-left: 38px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.followup-suggestions__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-muted);
}

.followup-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.followup-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border: 1px solid #c7d2fe;
  border-radius: var(--radius-pill);
  background: #fff;
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 600;
  text-align: left;
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.followup-chip:hover {
  background: var(--accent-soft);
  border-color: var(--accent);
  transform: translateY(-1px);
}

/* Pinned Bottom Composer */
.composer {
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.composer-context-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.composer-context-hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 650;
  color: var(--accent-strong);
}

.scenarios-toggle-btn {
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 650;
}

.scenarios-toggle-btn:hover {
  border-color: #a5b4fc;
  color: var(--accent-strong);
}

.composer-row {
  display: flex;
  gap: 8px;
}

.composer-input {
  flex: 1;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  font-size: 13px;
  background: #fff;
}

.run-btn {
  height: 38px;
  padding: 0 16px;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.stop-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 16px;
  border: 1px solid #fca5a5;
  border-radius: var(--radius-pill);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 13px;
  font-weight: 650;
}

.sample-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sample-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-muted);
}

.sample-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px 3px 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}

.sample-chip:hover:not(:disabled) {
  border-color: #a5b4fc;
  color: var(--accent-strong);
  background: #fff;
}

.chip-badge {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 9.5px;
  font-weight: 700;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.sample-chip--loop .chip-badge {
  background: #fef3c7;
  color: #b45309;
}

.sample-chip--guardrail .chip-badge {
  background: var(--danger-soft);
  color: var(--danger);
}

.sample-chip--pii .chip-badge {
  background: #ecfeff;
  color: #0e7490;
}

.sample-chip--clarify .chip-badge {
  background: #fef3c7;
  color: #92400e;
}

.mode-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}

.mode-pill--draft {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.mode-pill--published {
  background: #ecfeff;
  color: #0e7490;
}

.status-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
  margin-left: auto;
  white-space: nowrap;
}

.status-pill--ok {
  background: var(--success-soft);
  color: var(--success);
}

.status-pill--warn {
  background: #fef3c7;
  color: #b45309;
}

.status-pill--clarify {
  background: #fef3c7;
  color: #92400e;
}

.status-pill--err {
  background: var(--danger-soft);
  color: var(--danger);
}

.status-pill--live {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.status-pill--neutral {
  background: var(--surface-muted);
  color: var(--text-muted);
}

.err-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 12px;
  flex-wrap: wrap;
}

.err-action-btn {
  margin-left: auto;
  padding: 3px 10px;
  border: 1px solid #fca5a5;
  border-radius: var(--radius-pill);
  background: #fff;
  color: var(--danger);
  font-size: 11px;
  font-weight: 700;
}

.err-action-btn:hover {
  background: var(--danger);
  color: #fff;
}

.empty-hint {
  font-size: 12px;
  color: var(--text-subtle);
}

@media (max-width: 1080px) {
  .sandbox-grid {
    grid-template-columns: 1fr;
  }
  .followup-suggestions {
    margin-left: 0;
  }
}
</style>
