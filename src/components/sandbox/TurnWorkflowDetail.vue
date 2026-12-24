<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  GitBranch,
  Layers,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
} from 'lucide-vue-next'
import WorkflowPipelineStepper from '@/components/sandbox/WorkflowPipelineStepper.vue'
import type {
  RecalledElement,
  ResolvedBindingSummary,
  SandboxDryRun,
  SandboxLoopIteration,
  SandboxProcessLogEntry,
  SandboxQueryAnalysis,
  SandboxSecurityGuardrail,
  SandboxWorkflowStage,
  SandboxWorkflowStageId,
  SqlValidationResult,
} from '@shared'

const props = withDefaults(
  defineProps<{
    turnKey: string
    isPrimaryTurn?: boolean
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
    totalDurationMs: number
    running?: boolean
  }>(),
  {
    isPrimaryTurn: false,
    running: false,
  },
)

function createCollapsedStages(): Record<SandboxWorkflowStageId, boolean> {
  return {
    queries: false,
    semantic_fetch: false,
    loop: false,
    generate_sql: false,
    security_guardrail: false,
    sql_validation: false,
    dry_run: false,
  }
}

const expandedStages = ref<Record<SandboxWorkflowStageId, boolean>>(createCollapsedStages())
const activeStageId = ref<SandboxWorkflowStageId | null>(null)
const selectedAttempt = ref<number>(Math.max(1, props.iterations.length))
const copiedSql = ref(false)
const showExplain = ref(false)

watch(
  () => props.iterations.length,
  (len) => {
    if (len > 0) {
      selectedAttempt.value = len
    }
  },
)

watch(
  () => props.stages,
  (stages) => {
    if (!props.running) return
    const liveStage = stages.find((s) => s.status === 'running' || s.status === 'retrying')
    if (liveStage) {
      activeStageId.value = liveStage.id
    }
  },
  { deep: true },
)

const displaySql = computed(() => {
  if (props.running) return props.currentSql
  const matched = props.iterations.find((i) => i.iteration === selectedAttempt.value)
  if (matched) return matched.candidateSql
  return props.currentSql
})

function stageElementId(stageId: SandboxWorkflowStageId): string {
  return props.isPrimaryTurn ? `stage-${stageId}` : `turn-${props.turnKey}-stage-${stageId}`
}

function toggleStage(stageId: SandboxWorkflowStageId): void {
  expandedStages.value = {
    ...expandedStages.value,
    [stageId]: !expandedStages.value[stageId],
  }
}

function scrollToStage(stageId: SandboxWorkflowStageId): void {
  activeStageId.value = stageId
  expandedStages.value = {
    ...expandedStages.value,
    [stageId]: true,
  }
  void nextTick(() => {
    const el = document.getElementById(stageElementId(stageId))
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  })
}

async function copySql(): Promise<void> {
  if (!displaySql.value) return
  try {
    await navigator.clipboard.writeText(displaySql.value)
    copiedSql.value = true
    setTimeout(() => {
      copiedSql.value = false
    }, 1600)
  } catch {
    // ignore clipboard restrictions in headless tests
  }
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
</script>

<template>
  <div class="trace-stages">
    <!-- Interactive 7-Stage Workflow Stepper + Live Timeline -->
    <WorkflowPipelineStepper
      :stages="stages"
      :logs="logs"
      :active-stage-id="activeStageId"
      :running="running"
      :loop-count="iterations.length"
      :max-iterations="maxIterations"
      :total-duration-ms="totalDurationMs"
      @select-stage="scrollToStage"
    />

    <!-- STAGE 1: Queries -->
    <section
      :id="stageElementId('queries')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'queries',
        'is-collapsed': !expandedStages.queries,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.queries"
        @click="toggleStage('queries')"
        @keydown.enter.prevent="toggleStage('queries')"
        @keydown.space.prevent="toggleStage('queries')"
      >
        <component
          :is="expandedStages.queries ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">1</span>
        <h3><MessageSquare :size="14" /> Queries — Intent &amp; Constraint Decomposition</h3>
        <span v-if="queryAnalysis" class="meta-badge">
          {{ queryAnalysis.intent.replace(/_/g, ' ') }}
        </span>
        <span v-if="queryAnalysis" class="meta-badge meta-badge--soft">
          {{ queryAnalysis.complexity }} complexity
        </span>
      </header>

      <div v-if="expandedStages.queries" class="stage-body">
        <div v-if="queryAnalysis" class="query-analysis-body">
          <p class="normalized-q">{{ queryAnalysis.normalizedQuery }}</p>
          <p v-if="queryAnalysis.followUpContext" class="context-banner">
            <Sparkles :size="12" /> {{ queryAnalysis.followUpContext }}
          </p>
          <div class="analysis-chips">
            <div v-if="queryAnalysis.extractedEntities.length > 0" class="chip-group">
              <span class="group-label">Entities</span>
              <span v-for="ent in queryAnalysis.extractedEntities" :key="ent" class="entity-chip">
                {{ ent }}
              </span>
            </div>
            <div v-if="queryAnalysis.extractedMetrics.length > 0" class="chip-group">
              <span class="group-label">Metrics</span>
              <span v-for="m in queryAnalysis.extractedMetrics" :key="m" class="metric-chip">
                {{ m }}
              </span>
            </div>
            <div v-if="queryAnalysis.extractedFilters.length > 0" class="chip-group">
              <span class="group-label">Filters</span>
              <span v-for="f in queryAnalysis.extractedFilters" :key="f" class="filter-chip">
                {{ f }}
              </span>
            </div>
          </div>
        </div>
        <p v-else class="empty-hint">Analyzing natural-language query…</p>
      </div>
    </section>

    <!-- STAGE 2: Semantic Fetch -->
    <section
      :id="stageElementId('semantic_fetch')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'semantic_fetch',
        'is-collapsed': !expandedStages.semantic_fetch,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.semantic_fetch"
        @click="toggleStage('semantic_fetch')"
        @keydown.enter.prevent="toggleStage('semantic_fetch')"
        @keydown.space.prevent="toggleStage('semantic_fetch')"
      >
        <component
          :is="expandedStages.semantic_fetch ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">2</span>
        <h3>
          <Layers :size="14" /> Semantic Fetch — Ontology Recall &amp; Physical Bindings ({{
            recalled.length
          }})
        </h3>
      </header>

      <div v-if="expandedStages.semantic_fetch" class="stage-body">
        <div class="recalled-grid">
          <div
            v-for="el in recalled"
            :key="`${el.kind}-${el.apiName}`"
            class="recalled-pill"
          >
            <span class="kind-tag">{{ el.kind }}</span>
            <strong>{{ el.name }}</strong>
            <code>{{ el.apiName }}</code>
            <span class="score-tag">{{ Math.round(el.score * 100) }}%</span>
          </div>
          <p v-if="recalled.length === 0" class="empty-hint">
            {{ running ? 'Fetching semantic elements from ontology…' : 'No elements recalled.' }}
          </p>
        </div>

        <div v-if="bindings" class="bindings-grid">
          <div class="bind-box">
            <h4><Database :size="11" /> Bound Physical Tables</h4>
            <div v-for="tbl in bindings.tables" :key="tbl.alias" class="bind-line">
              <strong>{{ tbl.objectName }}</strong>
              <code>{{ tbl.tableFqn }} AS {{ tbl.alias }}</code>
              <span v-if="tbl.rowFilterSql" class="filter-tag">WHERE {{ tbl.rowFilterSql }}</span>
            </div>
          </div>
          <div class="bind-box">
            <h4><GitBranch :size="11" /> JOIN ON Paths &amp; Business Filters</h4>
            <div
              v-for="jp in bindings.joinPaths"
              :key="jp.linkName"
              class="bind-line"
            >
              <strong>{{ jp.linkName }} ({{ jp.cardinality }} · {{ jp.mode }})</strong>
              <code>{{ jp.joinSql }}</code>
            </div>
            <div
              v-for="w in bindings.wherePredicates"
              :key="w"
              class="bind-line"
            >
              <span class="filter-tag">WHERE {{ w }}</span>
            </div>
            <p
              v-if="
                bindings.joinPaths.length === 0 &&
                bindings.wherePredicates.length === 0
              "
              class="empty-hint"
            >
              Single-table scan with no extra join paths or business filters.
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- STAGE 3: Loop (Agent Reasoning & Self-Correction) -->
    <section
      :id="stageElementId('loop')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'loop',
        'is-collapsed': !expandedStages.loop,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.loop"
        @click="toggleStage('loop')"
        @keydown.enter.prevent="toggleStage('loop')"
        @keydown.space.prevent="toggleStage('loop')"
      >
        <component
          :is="expandedStages.loop ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">3</span>
        <h3><RefreshCw :size="14" /> Loop — Iterative Reasoning &amp; Self-Correction</h3>
        <span
          class="status-pill"
          :class="
            iterations.some((i) => i.status === 'blocked')
              ? 'status-pill--err'
              : iterations.length > 1
                ? 'status-pill--warn'
                : 'status-pill--ok'
          "
        >
          {{
            iterations.some((i) => i.status === 'blocked')
              ? 'HALTED BY GUARDRAIL'
              : iterations.length > 1
                ? `${iterations.length} ITERATIONS · AUTO-REPAIRED`
                : `ITERATION ${Math.max(1, iterations.length)} / ${maxIterations}`
          }}
        </span>
      </header>

      <div v-if="expandedStages.loop" class="stage-body">
        <div v-if="iterations.length > 0" class="loop-cards">
          <div
            v-for="iter in iterations"
            :key="iter.iteration"
            class="loop-iter-card"
            :class="[
              `loop-iter-card--${iter.status}`,
              { 'is-active': selectedAttempt === iter.iteration },
            ]"
            @click="selectedAttempt = iter.iteration"
          >
            <div class="loop-iter-head">
              <span class="iter-badge">Iteration #{{ iter.iteration }}</span>
              <span class="iter-status" :class="`iter-status--${iter.status}`">
                {{
                  iter.status === 'retrying'
                    ? 'Diagnostic Found -> Retry'
                    : iter.status === 'blocked'
                      ? 'Blocked'
                      : iter.status === 'succeeded'
                        ? 'Converged'
                        : 'Failed'
                }}
              </span>
              <span class="iter-dur">{{ iter.durationMs }}ms</span>
            </div>
            <p class="iter-plan">{{ iter.plan }}</p>
            <div v-if="iter.feedback" class="iter-callout iter-callout--warn">
              <AlertTriangle :size="12" />
              <span><strong>Loop Feedback:</strong> {{ iter.feedback }}</span>
            </div>
            <div v-if="iter.correctionApplied" class="iter-callout iter-callout--ok">
              <CheckCircle2 :size="12" />
              <span><strong>Self-Correction Applied:</strong> {{ iter.correctionApplied }}</span>
            </div>
          </div>
        </div>
        <p v-else class="empty-hint">Waiting for Agent Loop to start…</p>
      </div>
    </section>

    <!-- STAGE 4: Generate SQL -->
    <section
      :id="stageElementId('generate_sql')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'generate_sql',
        'is-collapsed': !expandedStages.generate_sql,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.generate_sql"
        @click="toggleStage('generate_sql')"
        @keydown.enter.prevent="toggleStage('generate_sql')"
        @keydown.space.prevent="toggleStage('generate_sql')"
      >
        <component
          :is="expandedStages.generate_sql ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">4</span>
        <h3><Code2 :size="14" /> Generate SQL — Executable Query Synthesis</h3>
        <span class="meta-badge meta-badge--soft">{{ sqlDialect }}</span>

        <div v-if="iterations.length > 1 && !running" class="attempt-switch" @click.stop>
          <button
            v-for="iter in iterations"
            :key="iter.iteration"
            type="button"
            class="attempt-btn"
            :class="{ 'is-active': selectedAttempt === iter.iteration }"
            @click="selectedAttempt = iter.iteration"
          >
            Attempt #{{ iter.iteration }}
            {{ iter.status === 'retrying' ? '(Draft)' : '(Repaired)' }}
          </button>
        </div>

        <button
          v-if="displaySql"
          type="button"
          class="copy-btn"
          @click.stop="copySql"
        >
          <Check v-if="copiedSql" :size="12" />
          <Copy v-else :size="12" />
          {{ copiedSql ? 'Copied' : 'Copy SQL' }}
        </button>
      </header>

      <div v-if="expandedStages.generate_sql" class="stage-body">
        <pre v-if="displaySql" class="sql-block">{{ displaySql }}</pre>
        <p v-else class="empty-hint">Synthesizing SQL query…</p>
      </div>
    </section>

    <!-- STAGE 5: Security Guardrail -->
    <section
      :id="stageElementId('security_guardrail')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'security_guardrail',
        'is-collapsed': !expandedStages.security_guardrail,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.security_guardrail"
        @click="toggleStage('security_guardrail')"
        @keydown.enter.prevent="toggleStage('security_guardrail')"
        @keydown.space.prevent="toggleStage('security_guardrail')"
      >
        <component
          :is="expandedStages.security_guardrail ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">5</span>
        <h3>
          <component
            :is="guardrail?.verdict === 'blocked' ? ShieldAlert : ShieldCheck"
            :size="14"
          />
          Security Guardrail — Governance, Read-Only &amp; PII Enforcement
        </h3>
        <span
          v-if="guardrail"
          class="status-pill"
          :class="
            guardrail.verdict === 'blocked'
              ? 'status-pill--err'
              : guardrail.verdict === 'masked'
                ? 'status-pill--warn'
                : 'status-pill--ok'
          "
        >
          {{
            guardrail.verdict === 'blocked'
              ? `BLOCKED · RISK ${guardrail.riskScore}/100`
              : guardrail.verdict === 'masked'
                ? `PASSED WITH PII MASKING · RISK ${guardrail.riskScore}/100`
                : `PASSED · RISK ${guardrail.riskScore}/100`
          }}
        </span>
      </header>

      <div v-if="expandedStages.security_guardrail" class="stage-body">
        <template v-if="guardrail">
          <div class="guardrail-meta">
            <span>Policy Profile: <strong>{{ guardrail.policyProfile }}</strong></span>
            <div class="risk-meter">
              <span>Risk Score</span>
              <div class="risk-bar">
                <div
                  class="risk-bar__fill"
                  :class="`risk-${guardrail.verdict}`"
                  :style="{ width: `${Math.max(6, guardrail.riskScore)}%` }"
                />
              </div>
              <strong>{{ guardrail.riskScore }}/100</strong>
            </div>
          </div>

          <div v-if="guardrail.blockedReason" class="guardrail-block-alert">
            <ShieldAlert :size="15" />
            <div>
              <strong>Execution Halted by Security Guardrail</strong>
              <p>{{ guardrail.blockedReason }}</p>
            </div>
          </div>

          <div class="guardrail-rules">
            <div
              v-for="rule in guardrail.rules"
              :key="rule.id"
              class="rule-row"
              :class="`rule-row--${rule.status}`"
            >
              <span class="rule-badge">{{ rule.status.toUpperCase() }}</span>
              <div class="rule-body">
                <strong>{{ rule.ruleName }}</strong>
                <p>{{ rule.detail }}</p>
                <div v-if="rule.affectedColumns.length > 0" class="rule-cols">
                  <code v-for="c in rule.affectedColumns" :key="c">{{ c }}</code>
                </div>
              </div>
            </div>
          </div>
        </template>
        <p v-else class="empty-hint">Pending Security Guardrail policy evaluation…</p>
      </div>
    </section>

    <!-- STAGE 6: SQL Validation -->
    <section
      :id="stageElementId('sql_validation')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'sql_validation',
        'is-collapsed': !expandedStages.sql_validation,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.sql_validation"
        @click="toggleStage('sql_validation')"
        @keydown.enter.prevent="toggleStage('sql_validation')"
        @keydown.space.prevent="toggleStage('sql_validation')"
      >
        <component
          :is="expandedStages.sql_validation ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">6</span>
        <h3>
          <component
            :is="validation?.valid ? ShieldCheck : ShieldAlert"
            :size="14"
          />
          SQL Validation — Static AST &amp; OpenMetadata Schema Verification
        </h3>
        <span
          v-if="validation"
          class="status-pill"
          :class="validation.valid ? 'status-pill--ok' : 'status-pill--err'"
        >
          {{
            validation.valid
              ? 'PASSED — Tables, Columns & Joins Verified'
              : 'DIAGNOSTICS FOUND'
          }}
        </span>
      </header>

      <div v-if="expandedStages.sql_validation" class="stage-body">
        <template v-if="validation">
          <div class="val-meta">
            <span>Tables: <code>{{ validation.referencedTables.join(', ') || '—' }}</code></span>
            <span>Columns: <code>{{ validation.referencedColumns.join(', ') || '—' }}</code></span>
          </div>

          <div v-if="validation.diagnostics.length > 0" class="diag-list">
            <div
              v-for="(d, idx) in validation.diagnostics"
              :key="idx"
              class="diag-row"
              :class="`diag-row--${d.severity}`"
            >
              <component :is="d.severity === 'error' ? AlertCircle : AlertTriangle" :size="14" />
              <div>
                <strong>{{ d.code }}</strong> — {{ d.message }}
                <p v-if="d.suggestion" class="diag-suggestion">{{ d.suggestion }}</p>
              </div>
            </div>
          </div>
          <p v-else class="val-ok">
            <CheckCircle2 :size="14" /> AST parsed cleanly; every table, column, enum literal, and
            join key matches OpenMetadata metadata.
          </p>

          <div
            v-if="validation.piiSafeSamplesChecked.length > 0"
            class="sample-verify"
          >
            <h4>PII-Safe Sample Value Verification</h4>
            <div class="sample-verify-list">
              <div
                v-for="sv in validation.piiSafeSamplesChecked"
                :key="`${sv.tableFqn}.${sv.column}`"
                class="sv-pill"
              >
                <code>{{ sv.column }}</code>
                <span v-if="sv.piiMasked" class="pii-tag">PII Masked</span>
                <span v-else>{{ sv.sampleValues.slice(0, 5).join(', ') }}</span>
              </div>
            </div>
          </div>
        </template>
        <p v-else class="empty-hint">Pending static AST &amp; OpenMetadata schema check…</p>
      </div>
    </section>

    <!-- STAGE 7: Dry Run -->
    <section
      :id="stageElementId('dry_run')"
      class="stage-card panel"
      :class="{
        'is-focused': activeStageId === 'dry_run',
        'is-collapsed': !expandedStages.dry_run,
      }"
    >
      <header
        class="stage-head stage-head--toggle"
        role="button"
        tabindex="0"
        :aria-expanded="expandedStages.dry_run"
        @click="toggleStage('dry_run')"
        @keydown.enter.prevent="toggleStage('dry_run')"
        @keydown.space.prevent="toggleStage('dry_run')"
      >
        <component
          :is="expandedStages.dry_run ? ChevronDown : ChevronRight"
          :size="14"
          class="stage-chevron"
        />
        <span class="stage-num">7</span>
        <h3><Table2 :size="14" /> Dry Run — EXPLAIN Plan &amp; Read-Only Preview</h3>
        <span
          v-if="dryRun"
          class="status-pill"
          :class="
            dryRun.status === 'executed'
              ? 'status-pill--ok'
              : dryRun.status === 'skipped_guardrail'
                ? 'status-pill--err'
                : 'status-pill--neutral'
          "
        >
          {{
            dryRun.status === 'executed'
              ? `EXECUTED · ${dryRun.returnedRows} ROWS`
              : dryRun.status === 'skipped_guardrail'
                ? 'SKIPPED — GUARDRAIL BLOCKED'
                : dryRun.status === 'skipped_clarification'
                  ? 'SKIPPED — AWAITING FOLLOW-UP'
                  : 'SKIPPED'
          }}
        </span>
      </header>

      <div v-if="expandedStages.dry_run" class="stage-body">
        <template v-if="dryRun">
          <div v-if="dryRun.status === 'executed'" class="dry-run-body">
            <div class="dry-metrics-strip">
              <div class="dry-kpi">
                <span>Engine</span>
                <strong>{{ dryRun.engine }}</strong>
              </div>
              <div class="dry-kpi">
                <span>Query Latency</span>
                <strong>{{ dryRun.executionTimeMs }}ms</strong>
              </div>
              <div class="dry-kpi">
                <span>Estimated Cost</span>
                <strong>{{ dryRun.estimatedCost }}</strong>
              </div>
              <div class="dry-kpi">
                <span>Rows Scanned</span>
                <strong>{{ dryRun.scannedRows.toLocaleString('en-US') }}</strong>
              </div>
              <div class="dry-kpi">
                <span>Preview Limit</span>
                <strong>{{ dryRun.returnedRows }} / {{ dryRun.rowLimit }}</strong>
              </div>
            </div>

            <div v-if="dryRun.maskedColumns.length > 0" class="masked-note">
              <ShieldCheck :size="13" />
              <span>
                Dynamic PII protection active on:
                <code>{{ dryRun.maskedColumns.join(', ') }}</code>
              </span>
            </div>

            <div v-if="dryRun.previewRows.length > 0" class="preview-table-wrap">
              <table class="preview-table">
                <thead>
                  <tr>
                    <th v-for="col in dryRun.columns" :key="col">{{ col }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rIdx) in dryRun.previewRows" :key="rIdx">
                    <td v-for="col in dryRun.columns" :key="col">
                      {{ formatCellValue(col, row[col]) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-if="dryRun.explainSteps.length > 0" class="explain-box">
              <button type="button" class="explain-toggle" @click="showExplain = !showExplain">
                <span>Query EXPLAIN Plan ({{ dryRun.explainSteps.length }} steps)</span>
                <span>{{ showExplain ? 'Hide' : 'Show' }}</span>
              </button>
              <pre v-if="showExplain" class="explain-pre">{{ dryRun.explainSteps.join('\n') }}</pre>
            </div>

            <p class="exec-note">{{ dryRun.note }}</p>
          </div>

          <div v-else class="dry-skipped-box">
            <ShieldAlert :size="16" />
            <div>
              <strong>Dry Run Not Executed</strong>
              <p>{{ dryRun.note }}</p>
            </div>
          </div>
        </template>
        <p v-else class="empty-hint">Waiting for Dry Run execution…</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.trace-stages {
  display: flex;
  flex-direction: column;
  gap: 8px;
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

.status-pill--err {
  background: var(--danger-soft);
  color: var(--danger);
}

.status-pill--neutral {
  background: var(--surface-muted);
  color: var(--text-muted);
}

/* Stage Cards */
.stage-card {
  padding: 10px 13px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.stage-card.is-collapsed {
  gap: 0;
}

.stage-card.is-focused {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.stage-head--toggle {
  cursor: pointer;
  user-select: none;
  border-radius: 6px;
}

.stage-head--toggle:hover h3 {
  color: var(--accent-strong);
}

.stage-chevron {
  color: var(--text-muted);
  flex-shrink: 0;
}

.stage-body {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.stage-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.stage-head h3 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
}

.stage-num {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  flex-shrink: 0;
}

.meta-badge {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 10.5px;
  font-weight: 700;
  text-transform: capitalize;
}

.meta-badge--soft {
  background: var(--surface-muted);
  color: var(--text-secondary);
}

/* Stage 1: Queries */
.query-analysis-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.normalized-q {
  font-size: 12.5px;
  color: var(--text-secondary);
}

.context-banner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 600;
}

.analysis-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.chip-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.group-label {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-subtle);
}

.entity-chip,
.metric-chip,
.filter-chip {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
}

.entity-chip {
  background: #eef2ff;
  color: #3730a3;
}

.metric-chip {
  background: #ecfdf5;
  color: #065f46;
}

.filter-chip {
  background: #fffbeb;
  color: #92400e;
  font-family: var(--font-mono);
}

/* Stage 2: Semantic Fetch */
.recalled-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.recalled-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-soft);
  font-size: 12px;
}

.kind-tag {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 10px;
  font-weight: 700;
}

.score-tag {
  font-size: 10.5px;
  color: var(--text-muted);
}

.bindings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.bind-box {
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-soft);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.bind-box h4 {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  text-transform: uppercase;
  color: var(--text-muted);
}

.bind-line {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
}

.bind-line code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--accent-strong);
  word-break: break-word;
}

.filter-tag {
  font-family: var(--font-mono);
  font-size: 11px;
  color: #b45309;
}

/* Stage 3: Loop */
.loop-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.loop-iter-card {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
}

.loop-iter-card.is-active {
  border-color: var(--accent);
  background: #fff;
  box-shadow: var(--shadow-xs);
}

.loop-iter-card--retrying {
  border-left: 3px solid #f59e0b;
}

.loop-iter-card--succeeded {
  border-left: 3px solid var(--success);
}

.loop-iter-card--blocked,
.loop-iter-card--failed {
  border-left: 3px solid var(--danger);
}

.loop-iter-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.iter-badge {
  font-size: 11px;
  font-weight: 700;
  font-family: var(--font-mono);
  color: var(--text);
}

.iter-status {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
}

.iter-status--succeeded {
  background: var(--success-soft);
  color: var(--success);
}

.iter-status--retrying {
  background: #fef3c7;
  color: #b45309;
}

.iter-status--blocked,
.iter-status--failed {
  background: var(--danger-soft);
  color: var(--danger);
}

.iter-dur {
  margin-left: auto;
  font-size: 10.5px;
  font-family: var(--font-mono);
  color: var(--text-subtle);
}

.iter-plan {
  font-size: 12px;
  color: var(--text-secondary);
}

.iter-callout {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 9px;
  border-radius: 7px;
  font-size: 11.5px;
}

.iter-callout--warn {
  background: #fffbeb;
  color: #92400e;
}

.iter-callout--ok {
  background: var(--success-soft);
  color: #065f46;
}

/* Stage 4: SQL */
.attempt-switch {
  display: inline-flex;
  gap: 4px;
  margin-left: auto;
}

.attempt-btn {
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface-soft);
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}

.attempt-btn.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: #fff;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}

.copy-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
}

.sql-block {
  margin: 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: #0f172a;
  color: #e2e8f0;
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-x: auto;
  white-space: pre-wrap;
}

/* Stage 5: Security Guardrail */
.guardrail-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-secondary);
}

.risk-meter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}

.risk-bar {
  width: 96px;
  height: 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  overflow: hidden;
}

.risk-bar__fill {
  height: 100%;
  border-radius: var(--radius-pill);
}

.risk-passed {
  background: var(--success);
}

.risk-masked {
  background: #f59e0b;
}

.risk-blocked {
  background: var(--danger);
}

.guardrail-block-alert {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid #fca5a5;
  background: var(--danger-soft);
  color: #991b1b;
  font-size: 12px;
}

.guardrail-rules {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.rule-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-soft);
  font-size: 11.5px;
}

.rule-row--blocked {
  border-color: #fca5a5;
  background: #fef2f2;
}

.rule-row--masked,
.rule-row--warning {
  border-color: #fcd34d;
  background: #fffbeb;
}

.rule-badge {
  padding: 2px 6px;
  border-radius: 5px;
  font-size: 9.5px;
  font-weight: 800;
  background: var(--success-soft);
  color: var(--success);
  flex-shrink: 0;
}

.rule-row--blocked .rule-badge {
  background: var(--danger);
  color: #fff;
}

.rule-row--masked .rule-badge,
.rule-row--warning .rule-badge {
  background: #f59e0b;
  color: #fff;
}

.rule-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.rule-body p {
  color: var(--text-secondary);
}

.rule-cols {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 3px;
}

.rule-cols code {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.06);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

/* Stage 6: SQL Validation */
.val-meta {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--text-muted);
}

.val-meta code {
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.val-ok {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--success);
  font-size: 12px;
  font-weight: 600;
}

.diag-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.diag-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.diag-row--error {
  background: var(--danger-soft);
  color: #991b1b;
}

.diag-row--warning {
  background: #fffbeb;
  color: #92400e;
}

.diag-suggestion {
  margin-top: 2px;
  font-size: 11px;
  opacity: 0.9;
}

.sample-verify h4 {
  font-size: 11px;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 5px;
}

.sample-verify-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.sv-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  font-size: 11px;
}

.pii-tag {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--danger-soft);
  color: var(--danger);
  font-weight: 700;
}

/* Stage 7: Dry Run */
.dry-run-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dry-metrics-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.dry-kpi {
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dry-kpi span {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-subtle);
}

.dry-kpi strong {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.masked-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 11.5px;
}

.masked-note code {
  font-family: var(--font-mono);
  font-weight: 700;
}

.preview-table-wrap {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow-x: auto;
}

.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.preview-table th {
  text-align: left;
  padding: 7px 10px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--text-secondary);
  white-space: nowrap;
}

.preview-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--text);
  white-space: nowrap;
}

.preview-table tbody tr:last-child td {
  border-bottom: none;
}

.preview-table tbody tr:hover {
  background: var(--surface-soft);
}

.explain-box {
  border: 1px solid var(--border);
  border-radius: 9px;
  overflow: hidden;
}

.explain-toggle {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
  border: none;
  background: var(--surface-soft);
  font-size: 11px;
  font-weight: 700;
  color: var(--text-secondary);
}

.explain-pre {
  margin: 0;
  padding: 9px 11px;
  background: #f8fafc;
  border-top: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 11px;
  color: #334155;
  overflow-x: auto;
}

.dry-skipped-box {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-soft);
  color: var(--text-secondary);
  font-size: 12px;
}

.exec-note {
  font-size: 11px;
  color: var(--text-subtle);
}

.empty-hint {
  font-size: 12px;
  color: var(--text-subtle);
}

@media (max-width: 1180px) {
  .dry-metrics-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .guardrail-rules {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 1080px) {
  .bindings-grid {
    grid-template-columns: 1fr;
  }
}
</style>
