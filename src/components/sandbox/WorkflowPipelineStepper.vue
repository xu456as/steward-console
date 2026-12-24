<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Terminal,
  XCircle,
} from 'lucide-vue-next'
import type {
  SandboxProcessLogEntry,
  SandboxStageStatus,
  SandboxWorkflowStage,
  SandboxWorkflowStageId,
} from '@shared'

const props = defineProps<{
  stages: SandboxWorkflowStage[]
  logs: SandboxProcessLogEntry[]
  activeStageId?: SandboxWorkflowStageId | null
  running: boolean
  loopCount: number
  maxIterations: number
  totalDurationMs: number
}>()

const emit = defineEmits<{
  (e: 'select-stage', stageId: SandboxWorkflowStageId): void
}>()

const showLogs = ref(false)

const stageIconMap: Record<SandboxWorkflowStageId, unknown> = {
  queries: MessageSquare,
  semantic_fetch: Database,
  loop: RefreshCw,
  generate_sql: Code2,
  security_guardrail: ShieldCheck,
  sql_validation: CheckCircle2,
  dry_run: Table2,
}

const isRetriedLoop = computed(() => props.loopCount > 1)
const preLoopStages = computed(() => props.stages.slice(0, 2))
const loopGroupStages = computed(() => props.stages.slice(2, 6))
const postLoopStages = computed(() => props.stages.slice(6))

function stageIndex(id: SandboxWorkflowStageId): number {
  const order: SandboxWorkflowStageId[] = [
    'queries',
    'semantic_fetch',
    'loop',
    'generate_sql',
    'security_guardrail',
    'sql_validation',
    'dry_run',
  ]
  return order.indexOf(id) + 1
}

function statusBadgeLabel(status: SandboxStageStatus): string {
  switch (status) {
    case 'running':
      return 'Running'
    case 'completed':
      return 'Done'
    case 'warning':
      return 'Masked'
    case 'retrying':
      return 'Retrying'
    case 'blocked':
      return 'Blocked'
    case 'failed':
      return 'Failed'
    case 'skipped':
      return 'Skipped'
    default:
      return 'Pending'
  }
}

function formatDuration(ms: number): string {
  if (!ms) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`
}

function stageLabelShort(id: SandboxWorkflowStageId): string {
  const map: Record<SandboxWorkflowStageId, string> = {
    queries: 'Queries',
    semantic_fetch: 'Semantic Fetch',
    loop: 'Loop',
    generate_sql: 'Generate SQL',
    security_guardrail: 'Guardrail',
    sql_validation: 'SQL Validation',
    dry_run: 'Dry Run',
  }
  return map[id]
}
</script>

<template>
  <section class="pipeline-shell panel" aria-label="7-stage NL2SQL workflow">
    <div class="pipeline-header">
      <div class="pipeline-title">
        <span class="pipeline-dot" :class="{ 'is-live': running }" />
        <h3>Agent Workflow Pipeline</h3>
        <span class="flow-caption">
          Queries → Semantic Fetch → Loop → Generate SQL → Security Guardrail → SQL Validation → Dry Run
        </span>
      </div>
      <div class="pipeline-metrics">
        <span v-if="isRetriedLoop" class="loop-pill">
          <RefreshCw :size="11" /> {{ loopCount }} / {{ maxIterations }} Loop Passes · Auto-Repaired
        </span>
        <span v-else class="iter-pill">
          Iteration {{ Math.max(1, loopCount) }} / {{ maxIterations }}
        </span>
        <span class="dur-pill">{{ formatDuration(totalDurationMs) }}</span>
      </div>
    </div>

    <!-- Visual 7-Stage Flow with Explicit Loop Group -->
    <div class="pipeline-track" role="list">
      <!-- Stages 1-2: Queries -> Semantic Fetch -->
      <template v-for="stage in preLoopStages" :key="stage.id">
        <button
          type="button"
          class="stage-node"
          :class="[`is-${stage.status}`, { 'is-selected': activeStageId === stage.id }]"
          role="listitem"
          @click="emit('select-stage', stage.id)"
        >
          <div class="node-top">
            <span class="node-num">{{ stageIndex(stage.id) }}</span>
            <component
              :is="stage.status === 'running' ? Loader2 : stageIconMap[stage.id]"
              :size="13"
              :class="{ spin: stage.status === 'running' }"
            />
            <span class="node-state">{{ statusBadgeLabel(stage.status) }}</span>
          </div>
          <strong class="node-label">{{ stage.label }}</strong>
          <span class="node-summary">{{ stage.summary || 'Waiting…' }}</span>
          <span class="node-time">{{ formatDuration(stage.durationMs) }}</span>
        </button>
        <span class="connector" aria-hidden="true">→</span>
      </template>

      <!-- Stages 3-6: Loop Container (Loop -> Generate SQL -> Security Guardrail -> SQL Validation) -->
      <div class="loop-bracket" :class="{ 'is-retried': isRetriedLoop }">
        <div class="loop-bracket__head">
          <span class="loop-bracket__title">
            <RefreshCw :size="11" :class="{ spin: running && loopGroupStages.some((s) => s.status === 'running' || s.status === 'retrying') }" />
            Iterative Self-Correction Loop
          </span>
          <span class="loop-bracket__hint">
            {{ isRetriedLoop ? `↺ Validation feedback looped back (${loopCount} attempts)` : '↺ Auto-retries on guardrail/AST diagnostics' }}
          </span>
        </div>
        <div class="loop-bracket__nodes">
          <template v-for="(stage, idx) in loopGroupStages" :key="stage.id">
            <button
              type="button"
              class="stage-node"
              :class="[`is-${stage.status}`, { 'is-selected': activeStageId === stage.id }]"
              role="listitem"
              @click="emit('select-stage', stage.id)"
            >
              <div class="node-top">
                <span class="node-num">{{ stageIndex(stage.id) }}</span>
                <component
                  :is="
                    stage.status === 'running'
                      ? Loader2
                      : stage.status === 'blocked'
                        ? ShieldAlert
                        : stage.status === 'failed'
                          ? XCircle
                          : stage.status === 'warning'
                            ? AlertTriangle
                            : stageIconMap[stage.id]
                  "
                  :size="13"
                  :class="{ spin: stage.status === 'running' || stage.status === 'retrying' }"
                />
                <span class="node-state">
                  {{ stage.attempt > 1 ? `#${stage.attempt} · ` : '' }}{{ statusBadgeLabel(stage.status) }}
                </span>
              </div>
              <strong class="node-label">{{ stage.label }}</strong>
              <span class="node-summary">{{ stage.summary || 'Waiting…' }}</span>
              <span class="node-time">{{ formatDuration(stage.durationMs) }}</span>
            </button>
            <span v-if="idx < loopGroupStages.length - 1" class="connector" aria-hidden="true">→</span>
          </template>
        </div>
      </div>

      <span class="connector" aria-hidden="true">→</span>

      <!-- Stage 7: Dry Run -->
      <template v-for="stage in postLoopStages" :key="stage.id">
        <button
          type="button"
          class="stage-node"
          :class="[`is-${stage.status}`, { 'is-selected': activeStageId === stage.id }]"
          role="listitem"
          @click="emit('select-stage', stage.id)"
        >
          <div class="node-top">
            <span class="node-num">{{ stageIndex(stage.id) }}</span>
            <component
              :is="stage.status === 'running' ? Loader2 : stageIconMap[stage.id]"
              :size="13"
              :class="{ spin: stage.status === 'running' }"
            />
            <span class="node-state">{{ statusBadgeLabel(stage.status) }}</span>
          </div>
          <strong class="node-label">{{ stage.label }}</strong>
          <span class="node-summary">{{ stage.summary || 'Waiting…' }}</span>
          <span class="node-time">{{ formatDuration(stage.durationMs) }}</span>
        </button>
      </template>
    </div>

    <!-- Live Process Event Timeline -->
    <div class="process-log-box">
      <button type="button" class="log-toggle" @click="showLogs = !showLogs">
        <component :is="showLogs ? ChevronDown : ChevronRight" :size="13" />
        <Terminal :size="13" />
        <span>Execution Process Timeline ({{ logs.length }} step{{ logs.length === 1 ? '' : 's' }})</span>
        <span v-if="running" class="live-tag">STREAMING</span>
      </button>

      <div v-if="showLogs" class="log-list">
        <div
          v-for="entry in logs"
          :key="entry.id"
          class="log-row"
          :class="`log-row--${entry.status}`"
          @click="emit('select-stage', entry.stage)"
        >
          <span class="log-offset">+{{ entry.offsetMs }}ms</span>
          <span class="log-stage">{{ stageLabelShort(entry.stage) }}</span>
          <span v-if="entry.iteration > 1" class="log-iter">iter #{{ entry.iteration }}</span>
          <span class="log-title">{{ entry.title }}</span>
          <span v-if="entry.detail" class="log-detail">{{ entry.detail }}</span>
        </div>
        <div v-if="running" class="log-row log-row--running">
          <Loader2 :size="12" class="spin" />
          <span class="log-title">Executing next workflow stage…</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pipeline-shell {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pipeline-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.pipeline-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pipeline-title h3 {
  font-size: 13px;
  font-weight: 700;
}

.pipeline-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--success);
}

.pipeline-dot.is-live {
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--accent-ring);
  animation: pulse 1.2s ease-in-out infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}

.flow-caption {
  font-size: 11px;
  color: var(--text-subtle);
  font-family: var(--font-mono);
}

.pipeline-metrics {
  display: flex;
  align-items: center;
  gap: 6px;
}

.loop-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: #fef3c7;
  color: #b45309;
  font-size: 10.5px;
  font-weight: 700;
}

.iter-pill,
.dur-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 600;
  font-family: var(--font-mono);
}

.pipeline-track {
  display: flex;
  align-items: stretch;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 0 4px;
}

.connector {
  display: flex;
  align-items: center;
  color: var(--text-subtle);
  font-size: 13px;
  font-weight: 700;
  flex-shrink: 0;
}

.loop-bracket {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 8px;
  border: 1.5px dashed #c7d2fe;
  border-radius: 12px;
  background: rgba(238, 242, 255, 0.45);
  flex-shrink: 0;
}

.loop-bracket.is-retried {
  border-color: #f59e0b;
  background: rgba(255, 251, 235, 0.65);
}

.loop-bracket__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.loop-bracket__title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--accent-strong);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.loop-bracket.is-retried .loop-bracket__title {
  color: #b45309;
}

.loop-bracket__hint {
  font-size: 10.5px;
  color: var(--text-muted);
}

.loop-bracket__nodes {
  display: flex;
  align-items: stretch;
  gap: 6px;
}

.stage-node {
  min-width: 126px;
  max-width: 152px;
  padding: 8px 9px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #fff;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    transform 0.16s ease;
  flex-shrink: 0;
}

.stage-node:hover {
  border-color: #a5b4fc;
  transform: translateY(-1px);
  box-shadow: var(--shadow-xs);
}

.stage-node.is-selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.stage-node.is-running {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.stage-node.is-completed {
  border-color: #a7f3d0;
  background: #f0fdf9;
}

.stage-node.is-warning,
.stage-node.is-retrying {
  border-color: #fcd34d;
  background: #fffbeb;
}

.stage-node.is-blocked,
.stage-node.is-failed {
  border-color: #fca5a5;
  background: #fef2f2;
}

.stage-node.is-skipped,
.stage-node.is-pending {
  opacity: 0.68;
  background: var(--surface-soft);
}

.node-top {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--text-muted);
}

.node-num {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-weight: 700;
  font-size: 9.5px;
}

.stage-node.is-completed .node-num {
  background: var(--success);
  color: #fff;
}

.stage-node.is-running .node-num {
  background: var(--accent);
  color: #fff;
}

.stage-node.is-blocked .node-num,
.stage-node.is-failed .node-num {
  background: var(--danger);
  color: #fff;
}

.stage-node.is-warning .node-num,
.stage-node.is-retrying .node-num {
  background: #d97706;
  color: #fff;
}

.node-state {
  margin-left: auto;
  font-weight: 700;
  text-transform: uppercase;
  font-size: 9px;
  letter-spacing: 0.03em;
}

.stage-node.is-completed .node-state {
  color: var(--success);
}

.stage-node.is-blocked .node-state,
.stage-node.is-failed .node-state {
  color: var(--danger);
}

.stage-node.is-warning .node-state,
.stage-node.is-retrying .node-state {
  color: #b45309;
}

.stage-node.is-running .node-state {
  color: var(--accent-strong);
}

.node-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
}

.node-summary {
  font-size: 10.5px;
  color: var(--text-secondary);
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 27px;
}

.node-time {
  margin-top: auto;
  font-size: 10px;
  font-family: var(--font-mono);
  color: var(--text-subtle);
}

.process-log-box {
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-soft);
  overflow: hidden;
}

.log-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border: none;
  background: transparent;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-secondary);
  text-align: left;
}

.log-toggle:hover {
  background: rgba(79, 70, 229, 0.04);
}

.live-tag {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: #fff;
  font-size: 9.5px;
  letter-spacing: 0.06em;
}

.log-list {
  border-top: 1px solid var(--border);
  max-height: 196px;
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: #fff;
}

.log-row {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 4px 7px;
  border-radius: 7px;
  font-size: 11.5px;
  cursor: pointer;
  flex-wrap: wrap;
}

.log-row:hover {
  background: var(--surface-soft);
}

.log-row--retry {
  background: #fffbeb;
}

.log-row--blocked {
  background: #fef2f2;
}

.log-row--running {
  color: var(--accent-strong);
  font-weight: 600;
}

.log-offset {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-subtle);
  min-width: 52px;
}

.log-stage {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.log-row--success .log-stage {
  background: var(--success-soft);
  color: var(--success);
}

.log-row--retry .log-stage,
.log-row--warning .log-stage {
  background: #fef3c7;
  color: #b45309;
}

.log-row--blocked .log-stage {
  background: var(--danger-soft);
  color: var(--danger);
}

.log-iter {
  padding: 1px 5px;
  border-radius: 4px;
  background: #fde68a;
  color: #92400e;
  font-size: 9.5px;
  font-weight: 700;
  font-family: var(--font-mono);
}

.log-title {
  font-weight: 650;
  color: var(--text);
}

.log-detail {
  color: var(--text-muted);
  font-size: 11px;
}
</style>
