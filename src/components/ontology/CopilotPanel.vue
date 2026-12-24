<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  AlertCircle,
  AtSign,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  GitBranch,
  Layers,
  Link2,
  Loader2,
  SearchCheck,
  Send,
  Sparkles,
  Square,
  User,
  Wrench,
  X,
} from 'lucide-vue-next'
import {
  CUSTOM_OPTION_ID,
  EKB_MENTION_SOURCE,
  hasEkbReference,
  type CopilotContextSource,
  type CopilotMessage,
  type CopilotSession,
  type CopilotToolEvent,
  type CopilotTurnInput,
  type MultipleChoiceQuestion,
  type OntologyProposalBatch,
  type WorkspaceSkill,
} from '@shared'

const props = withDefaults(
  defineProps<{
    session: CopilotSession | null
    loading: boolean
    selectedTableCount: number
    skills?: WorkspaceSkill[]
    streamingText?: string
    reasoningText?: string
    statusHint?: string
    liveSteps?: CopilotToolEvent[]
    draftObjectCount?: number
    draftLinkCount?: number
    pendingProposal?: OntologyProposalBatch | null
  }>(),
  {
    skills: () => [],
    streamingText: '',
    reasoningText: '',
    statusHint: '',
    liveSteps: () => [],
    draftObjectCount: 0,
    draftLinkCount: 0,
    pendingProposal: null,
  },
)

const emit = defineEmits<{
  sendTurn: [payload: CopilotTurnInput]
  cancelTurn: []
  openSkills: []
  acceptAllProposals: []
}>()

const enabledSkills = computed(() => props.skills.filter((s) => s.enabled))

const feedEl = ref<HTMLElement | null>(null)
const composerInputEl = ref<HTMLInputElement | null>(null)
const messageInput = ref('')
const selectedSources = ref<CopilotContextSource[]>([])
const selections = reactive<Record<string, string[]>>({})
const customTexts = reactive<Record<string, string>>({})
const expandedToolTrace = reactive<Record<string, boolean>>({})

interface MentionTrigger {
  start: number
  end: number
  query: string
}

interface MentionOption {
  id: CopilotContextSource
  label: string
  name: string
  description: string
  keywords: string[]
}

const MENTION_OPTIONS: MentionOption[] = [
  {
    ...EKB_MENTION_SOURCE,
    keywords: ['ekb', 'kb', 'enterprise', 'knowledge', 'base', 'docs', 'policy', '企业知识库', '知识库'],
  },
]

const mention = ref<MentionTrigger | null>(null)
const activeMentionIndex = ref(0)
let blurCloseTimer: number | undefined

const filteredMentionOptions = computed(() => {
  const state = mention.value
  if (!state) return []
  const q = state.query.trim().toLowerCase()
  if (!q) return MENTION_OPTIONS
  return MENTION_OPTIONS.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      opt.name.toLowerCase().includes(q) ||
      opt.description.toLowerCase().includes(q) ||
      opt.keywords.some((kw) => kw.includes(q)),
  )
})

const hasEkbSelected = computed(() => selectedSources.value.includes('ekb'))
const canSubmitMessage = computed(
  () => !props.loading && (messageInput.value.trim().length > 0 || selectedSources.value.length > 0),
)

function hasMessageEkb(msg: CopilotMessage): boolean {
  return hasEkbReference({ message: msg.content, sources: msg.sources })
}

function syncMentionFromInput(): void {
  const input = composerInputEl.value
  const val = messageInput.value
  const caret = input?.selectionStart ?? val.length
  const before = val.slice(0, caret)
  const atIndex = before.lastIndexOf('@')
  if (atIndex === -1) {
    mention.value = null
    return
  }
  const charBefore = atIndex > 0 ? before[atIndex - 1] : ''
  if (charBefore && !/\s/.test(charBefore)) {
    mention.value = null
    return
  }
  const query = before.slice(atIndex + 1)
  if (/\s/.test(query)) {
    mention.value = null
    return
  }
  mention.value = { start: atIndex, end: caret, query }
  activeMentionIndex.value = 0
}

function selectMentionOption(option: MentionOption): void {
  const state = mention.value
  if (state) {
    const before = messageInput.value.slice(0, state.start)
    const after = messageInput.value.slice(state.end)
    const needsSpace = before.length > 0 && !before.endsWith(' ') && after.length > 0 && !after.startsWith(' ')
    const nextValue = `${before}${needsSpace ? ' ' : ''}${after}`.replace(/^\s+/, '')
    messageInput.value = nextValue
  }
  if (!selectedSources.value.includes(option.id)) {
    selectedSources.value = [...selectedSources.value, option.id]
  }
  mention.value = null
  activeMentionIndex.value = 0
  void nextTick(() => {
    const input = composerInputEl.value
    if (!input) return
    input.focus()
    const pos = state ? Math.min(state.start, messageInput.value.length) : messageInput.value.length
    input.setSelectionRange(pos, pos)
  })
}

function removeSource(sourceId: CopilotContextSource): void {
  selectedSources.value = selectedSources.value.filter((s) => s !== sourceId)
  composerInputEl.value?.focus()
}

function handleComposerBlur(): void {
  if (blurCloseTimer) window.clearTimeout(blurCloseTimer)
  blurCloseTimer = window.setTimeout(() => {
    mention.value = null
  }, 120)
}

function handleComposerKeydown(event: KeyboardEvent): void {
  if (mention.value) {
    const count = filteredMentionOptions.value.length
    if (event.key === 'ArrowDown' && count > 0) {
      event.preventDefault()
      activeMentionIndex.value = (activeMentionIndex.value + 1) % count
      return
    }
    if (event.key === 'ArrowUp' && count > 0) {
      event.preventDefault()
      activeMentionIndex.value = (activeMentionIndex.value - 1 + count) % count
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      mention.value = null
      return
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.isComposing && count > 0) {
      event.preventDefault()
      const picked = filteredMentionOptions.value[activeMentionIndex.value]
      if (picked) selectMentionOption(picked)
      return
    }
  }

  if (
    event.key === 'Backspace' &&
    selectedSources.value.length > 0 &&
    (composerInputEl.value?.selectionStart ?? messageInput.value.length) === 0 &&
    (composerInputEl.value?.selectionEnd ?? messageInput.value.length) === 0
  ) {
    selectedSources.value = selectedSources.value.slice(0, -1)
  }
}

onBeforeUnmount(() => {
  if (blurCloseTimer) window.clearTimeout(blurCloseTimer)
})

interface QuickAction {
  id: string
  label: string
  icon: typeof Link2
  payload: { message?: string; triggerInitialDraft?: boolean }
}

const quickActions = computed<QuickAction[]>(() => {
  const actions: QuickAction[] = []
  if (props.selectedTableCount > 0 && props.draftObjectCount === 0) {
    actions.push({
      id: 'qa_initial',
      label: 'Infer Entities & Links',
      icon: Sparkles,
      payload: { triggerInitialDraft: true },
    })
  }
  actions.push(
    {
      id: 'qa_links',
      label: 'Discover Missing Links',
      icon: Link2,
      payload: {
        message: 'Scan OpenMetadata foreign keys and bridge tables to discover and add missing Link relationships',
      },
    },
    {
      id: 'qa_audit',
      label: 'Model Health Audit',
      icon: SearchCheck,
      payload: {
        message: 'Run a coverage audit on the current ontology to check for missing Links, metrics, and business filters',
      },
    },
    {
      id: 'qa_split',
      label: 'Split Sub-Entities',
      icon: GitBranch,
      payload: {
        message: 'How should we split business sub-entities (e.g., by customer segment or business type)?',
      },
    },
    {
      id: 'qa_kpi',
      label: 'Add KPIs / Filters',
      icon: BarChart3,
      payload: {
        message: 'Add core aggregate KPI metrics and reusable business filters for the current entities',
      },
    },
  )
  return actions
})

const pendingProposalBreakdown = computed(() => {
  const items = (props.pendingProposal?.items ?? []).filter((i) => i.status === 'pending')
  if (items.length === 0) return null
  const objects = items.filter((i) => i.entityType === 'object').length
  const links = items.filter((i) => i.entityType === 'link').length
  const metrics = items.filter((i) => i.entityType === 'metric').length
  const filters = items.filter((i) => i.entityType === 'businessFilter').length
  const parts = [
    objects > 0 ? `${objects} Objects` : '',
    links > 0 ? `${links} Links` : '',
    metrics > 0 ? `${metrics} Metrics` : '',
    filters > 0 ? `${filters} Filters` : '',
  ].filter(Boolean)
  return {
    batchId: props.pendingProposal!.id,
    total: items.length,
    summary: parts.join(' · ') || `${items.length} change(s)`,
  }
})

function triggerQuickAction(action: QuickAction): void {
  if (props.loading) return
  emit('sendTurn', action.payload)
}

function toggleTrace(msgId: string): void {
  expandedToolTrace[msgId] = !expandedToolTrace[msgId]
}

function answeredLabelsText(q: MultipleChoiceQuestion): string {
  const labels = q.selectedOptionIds
    .map((id) => {
      if (id === CUSTOM_OPTION_ID) return 'Custom specification'
      return q.options.find((o) => o.id === id)?.label ?? id
    })
    .filter(Boolean)
  return labels.length > 0 ? labels.join(', ') : ''
}

watch(
  () => [
    props.session?.messages.length ?? 0,
    props.streamingText.length,
    props.reasoningText.length,
    props.liveSteps.length,
    props.loading,
  ],
  async () => {
    await nextTick()
    if (feedEl.value) {
      feedEl.value.scrollTop = feedEl.value.scrollHeight
    }
  },
)

function toggleOption(q: MultipleChoiceQuestion, optionId: string): void {
  if (q.answered) return
  if (!q.multiSelect) {
    selections[q.id] = [optionId]
    return
  }
  const current = new Set(selections[q.id] ?? [])
  if (current.has(optionId)) current.delete(optionId)
  else current.add(optionId)
  selections[q.id] = Array.from(current)
}

function isSelected(q: MultipleChoiceQuestion, optionId: string): boolean {
  if (q.answered) return q.selectedOptionIds.includes(optionId)
  return (selections[q.id] ?? []).includes(optionId)
}

function isCustomExpanded(q: MultipleChoiceQuestion): boolean {
  return isSelected(q, CUSTOM_OPTION_ID)
}

function submitQuestion(q: MultipleChoiceQuestion): void {
  const chosen = selections[q.id] ?? []
  if (chosen.length === 0 || props.loading) return
  emit('sendTurn', {
    answers: [
      {
        questionId: q.id,
        selectedOptionIds: chosen,
        customText: customTexts[q.id]?.trim() ?? '',
      },
    ],
  })
}

function submitMessage(): void {
  if (props.loading) return
  const text = messageInput.value.trim()
  const sources: CopilotContextSource[] = [...selectedSources.value]
  if (hasEkbReference({ message: text }) && !sources.includes('ekb')) {
    sources.push('ekb')
  }
  if (!text && sources.length === 0) return

  const finalMessage =
    text ||
    'Search Enterprise Knowledge Base (EKB) for relevant domain policies, definitions, and modeling rules, then propose ontology updates.'

  messageInput.value = ''
  selectedSources.value = []
  mention.value = null
  emit('sendTurn', {
    message: finalMessage,
    ...(sources.length > 0 ? { sources } : {}),
  })
}
</script>

<template>
  <aside class="copilot-panel panel" aria-label="Top-down refine">
    <header class="copilot-head">
      <div class="copilot-head__title">
        <span class="copilot-icon"><Bot :size="15" /></span>
        <div>
          <h3>Top-down refine</h3>
          <p class="copilot-sub">Synced with live Draft &amp; canvas diffs</p>
        </div>
      </div>
    </header>

    <!-- Active workspace modeling skills indicator -->
    <div class="skills-strip">
      <span class="skills-strip__label">
        <BookOpen :size="11" />
        Skills:
      </span>
      <div v-if="enabledSkills.length > 0" class="skills-strip__chips">
        <span
          v-for="skill in enabledSkills"
          :key="skill.id"
          class="skill-chip"
          :title="skill.description || skill.content.slice(0, 140)"
        >
          {{ skill.name }}
        </span>
      </div>
      <span v-else class="skills-strip__empty">None active</span>
      <button
        type="button"
        class="skills-strip__btn"
        title="Configure workspace modeling skills"
        @click="emit('openSkills')"
      >
        {{ enabledSkills.length > 0 ? 'Manage' : 'Set Skills' }}
      </button>
    </div>

    <!-- Cluster progress chips when >25 tables clustered -->
    <div v-if="session && session.clusters.length > 0" class="cluster-strip">
      <span class="cluster-strip__label">
        <Layers :size="12" />
        Themes:
      </span>
      <span
        v-for="c in session.clusters"
        :key="c.id"
        class="cluster-chip"
        :class="{ 'is-drafted': c.drafted }"
      >
        <CheckCircle2 v-if="c.drafted" :size="11" />
        {{ c.name }} ({{ c.tableFqns.length }})
      </span>
    </div>

    <div ref="feedEl" class="copilot-feed">
      <div v-if="!session || session.messages.length === 0" class="copilot-empty">
        <Sparkles :size="20" class="copilot-empty__icon" />
        <p>
          Ask Top-down refine to refine your Ontology, discover FK &amp; M:N bridge Links, resolve
          join/filter ambiguities with multiple-choice cards, or cluster &gt;25 OpenMetadata tables.
        </p>
      </div>

      <div
        v-for="msg in session?.messages ?? []"
        :key="msg.id"
        class="msg"
        :class="`msg--${msg.role}`"
      >
        <div class="msg-head">
          <component :is="msg.role === 'user' ? User : Bot" :size="12" />
          <span>{{ msg.role === 'user' ? 'You' : 'Top-down refine' }}</span>
          <span
            v-if="msg.role === 'user' && hasMessageEkb(msg)"
            class="msg-source-badge"
            :title="EKB_MENTION_SOURCE.description"
          >
            <Database :size="10" />
            @EKB
          </span>
        </div>
        <p class="msg-body">{{ msg.content }}</p>

        <!-- Historical DataAgent tool / subagent steps (click to inspect summaries) -->
        <div v-if="msg.toolEvents && msg.toolEvents.length > 0" class="tool-block">
          <div class="tool-strip">
            <button
              v-for="ev in msg.toolEvents"
              :key="ev.id"
              type="button"
              class="tool-chip"
              :class="`tool-chip--${ev.status}`"
              :title="ev.summary || ev.name"
              @click="toggleTrace(msg.id)"
            >
              <Cpu v-if="ev.kind === 'subagent'" :size="11" />
              <Wrench v-else :size="11" />
              {{ ev.name }}
            </button>
            <button
              type="button"
              class="trace-toggle-btn"
              :aria-expanded="Boolean(expandedToolTrace[msg.id])"
              @click="toggleTrace(msg.id)"
            >
              <component :is="expandedToolTrace[msg.id] ? ChevronUp : ChevronDown" :size="11" />
              {{ expandedToolTrace[msg.id] ? 'Hide Trace' : 'Execution Trace' }}
            </button>
          </div>
          <ul v-if="expandedToolTrace[msg.id]" class="trace-detail-list">
            <li v-for="ev in msg.toolEvents" :key="`detail-${ev.id}`" class="trace-detail-item">
              <code>{{ ev.name }}</code>
              <span>{{ ev.summary || ev.status }}</span>
            </li>
          </ul>
        </div>

        <!-- Live Pending Proposal Attachment Pill -->
        <div
          v-if="
            msg.proposalBatchId &&
            pendingProposalBreakdown &&
            msg.proposalBatchId === pendingProposalBreakdown.batchId
          "
          class="proposal-pill-bar"
        >
          <span class="proposal-pill-bar__info">
            <Sparkles :size="12" />
            Pending Proposals: {{ pendingProposalBreakdown.summary }}
          </span>
          <button
            type="button"
            class="proposal-pill-bar__btn"
            :disabled="loading"
            @click="emit('acceptAllProposals')"
          >
            <CheckCheck :size="11" />
            Accept All
          </button>
        </div>

        <!-- Multiple-Choice Question Cards -->
        <div
          v-for="q in msg.questions"
          :key="q.id"
          class="mc-card"
          :class="{ 'is-answered': q.answered }"
        >
          <div class="mc-card__head">
            <span class="mc-badge">{{ q.multiSelect ? 'Multi-Select' : 'Single-Select' }}</span>
            <p class="mc-prompt">{{ q.prompt }}</p>
          </div>

          <div class="mc-options">
            <label
              v-for="opt in q.options"
              :key="opt.id"
              class="mc-opt"
              :class="{ 'is-picked': isSelected(q, opt.id) }"
            >
              <input
                :type="q.multiSelect ? 'checkbox' : 'radio'"
                :name="`mc-${q.id}`"
                :checked="isSelected(q, opt.id)"
                :disabled="q.answered || loading"
                @change="toggleOption(q, opt.id)"
              />
              <div class="mc-opt__text">
                <strong>
                  {{ opt.label }}
                  <span v-if="opt.recommended" class="rec-pill">Recommended</span>
                </strong>
                <span v-if="opt.description" class="mc-opt__desc">{{ opt.description }}</span>
              </div>
            </label>
          </div>

          <!-- Custom Free-Text Input when Other: Custom specification is selected -->
          <textarea
            v-if="isCustomExpanded(q)"
            v-model="customTexts[q.id]"
            class="mc-custom-input"
            rows="2"
            :disabled="q.answered || loading"
            placeholder="Enter custom business semantics, entity split rules, or join conditions…"
          ></textarea>

          <div v-if="!q.answered" class="mc-card__foot">
            <button
              type="button"
              class="mc-submit-btn"
              :disabled="loading || !(selections[q.id]?.length)"
              @click="submitQuestion(q)"
            >
              <Loader2 v-if="loading" :size="12" class="spin" />
              Submit Selection{{
                q.multiSelect && (selections[q.id]?.length ?? 0) > 0
                  ? ` (${selections[q.id].length})`
                  : ''
              }}
            </button>
          </div>
          <p v-else class="mc-answered-note">
            <CheckCircle2 :size="12" /> Submitted
            <span v-if="answeredLabelsText(q)"> · {{ answeredLabelsText(q) }}</span>
            <span v-if="q.customText"> · "{{ q.customText }}"</span>
          </p>
        </div>
      </div>

      <div v-if="loading" class="msg msg--assistant msg--streaming">
        <div class="msg-head">
          <Bot :size="12" />
          <span>Top-down refine</span>
          <Loader2 :size="11" class="spin" />
        </div>

        <div v-if="liveSteps.length > 0" class="live-steps">
          <div
            v-for="step in liveSteps"
            :key="step.id"
            class="live-step"
            :class="`live-step--${step.status}`"
          >
            <Loader2 v-if="step.status === 'running'" :size="11" class="spin" />
            <AlertCircle v-else-if="step.status === 'error'" :size="11" />
            <CheckCircle2 v-else :size="11" />
            <span class="live-step__kind">{{ step.kind === 'subagent' ? 'Agent' : 'Tool' }}</span>
            <strong class="live-step__name">{{ step.name }}</strong>
            <span v-if="step.summary" class="live-step__summary">{{ step.summary }}</span>
          </div>
        </div>

        <p v-if="reasoningText && !streamingText" class="reasoning-box">
          {{ reasoningText.slice(-320) }}
        </p>

        <p v-if="streamingText" class="msg-body msg-body--stream">{{ streamingText }}</p>
        <div v-else class="copilot-thinking">
          {{ statusHint || 'Analyzing live Draft & OpenMetadata context via DataAgent…' }}
        </div>
      </div>
    </div>

    <!-- Context-aware quick action chips -->
    <div class="quick-actions" aria-label="Top-down refine quick actions">
      <button
        v-for="qa in quickActions"
        :key="qa.id"
        type="button"
        class="quick-chip"
        :disabled="loading"
        @click="triggerQuickAction(qa)"
      >
        <component :is="qa.icon" :size="11" />
        {{ qa.label }}
      </button>
    </div>

    <div class="copilot-composer-wrap">
      <!-- @ Mention Popover (Enterprise Knowledge Base) -->
      <div
        v-if="mention"
        class="mention-popover"
        role="listbox"
        aria-label="Knowledge sources"
        @mousedown.prevent
      >
        <div class="mention-popover__head">
          <span class="mention-popover__title">
            <AtSign :size="11" />
            Connect Knowledge Source
          </span>
          <span class="mention-popover__hint">Enter select · Esc close</span>
        </div>

        <div v-if="filteredMentionOptions.length === 0" class="mention-popover__empty">
          No knowledge sources match “{{ mention.query }}”.
        </div>

        <div v-else class="mention-popover__list">
          <button
            v-for="(opt, idx) in filteredMentionOptions"
            :key="opt.id"
            type="button"
            role="option"
            class="mention-option"
            :class="{ 'is-active': idx === activeMentionIndex }"
            :aria-selected="idx === activeMentionIndex"
            @mouseenter="activeMentionIndex = idx"
            @mousedown.prevent="selectMentionOption(opt)"
          >
            <span class="mention-option__icon" aria-hidden="true">
              <Database :size="14" />
            </span>
            <span class="mention-option__body">
              <span class="mention-option__top">
                <strong class="mention-option__label">{{ opt.label }}</strong>
                <span class="mention-option__badge">{{ opt.name }}</span>
                <span v-if="selectedSources.includes(opt.id)" class="mention-option__connected">
                  <Check :size="10" />
                  Connected
                </span>
              </span>
              <span class="mention-option__desc">{{ opt.description }}</span>
            </span>
          </button>
        </div>
      </div>

      <!-- Attached Knowledge Source Chips -->
      <div v-if="selectedSources.length > 0" class="composer-sources" aria-label="Attached knowledge sources">
        <span
          v-if="hasEkbSelected"
          class="source-chip source-chip--ekb"
          :title="EKB_MENTION_SOURCE.description"
        >
          <Database :size="11" />
          <strong>@EKB</strong>
          <span class="source-chip__meta">Enterprise Knowledge Base</span>
          <button
            type="button"
            class="source-chip__remove"
            aria-label="Remove EKB knowledge source"
            @click="removeSource('ekb')"
          >
            <X :size="11" />
          </button>
        </span>
      </div>

      <form class="copilot-composer" @submit.prevent="submitMessage">
        <input
          ref="composerInputEl"
          v-model="messageInput"
          :placeholder="
            hasEkbSelected
              ? 'Describe what to search in EKB & model…'
              : 'Instruct Top-down refine (type @ for EKB)…'
          "
          :disabled="loading"
          :aria-expanded="Boolean(mention)"
          aria-autocomplete="list"
          @input="syncMentionFromInput"
          @click="syncMentionFromInput"
          @keydown="handleComposerKeydown"
          @blur="handleComposerBlur"
        />
        <button
          v-if="loading"
          type="button"
          class="stop-btn"
          title="Stop DataAgent run"
          @click="emit('cancelTurn')"
        >
          <Square :size="12" />
        </button>
        <button v-else type="submit" class="send-btn" :disabled="!canSubmitMessage">
          <Send :size="14" />
        </button>
      </form>
    </div>
  </aside>
</template>

<style scoped>
.copilot-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  width: 340px;
  flex-shrink: 0;
}

.copilot-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
}

.copilot-head__title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.copilot-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.copilot-head h3 {
  font-size: 13px;
  font-weight: 700;
}

.copilot-sub {
  font-size: 10.5px;
  color: var(--text-muted);
}

.cluster-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  background: #f8faff;
  font-size: 10.5px;
}

.skills-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  background: #fafbff;
  font-size: 10.5px;
}

.skills-strip__label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 700;
  color: var(--text-muted);
  flex-shrink: 0;
}

.skills-strip__chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.skill-chip {
  display: inline-flex;
  align-items: center;
  max-width: 140px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skills-strip__empty {
  flex: 1;
  color: var(--text-muted);
}

.skills-strip__btn {
  flex-shrink: 0;
  padding: 2px 7px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.skills-strip__btn:hover {
  border-color: #c7d2fe;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.cluster-strip__label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 700;
  color: var(--text-muted);
}

.cluster-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
}

.cluster-chip.is-drafted {
  background: var(--success-soft);
  color: var(--success);
}

.copilot-feed {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.copilot-empty {
  margin: auto;
  text-align: center;
  padding: 16px;
  font-size: 12px;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.copilot-empty__icon {
  color: var(--accent);
}

.msg {
  padding: 9px 10px;
  border-radius: 10px;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.msg--user {
  background: var(--accent-soft);
  color: var(--text);
  margin-left: 16px;
}

.msg--assistant {
  background: var(--surface-soft);
  border: 1px solid var(--border);
}

.msg-head {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--text-muted);
}

.msg-body {
  white-space: pre-wrap;
  line-height: 1.45;
}

.mc-card {
  margin-top: 4px;
  padding: 9px;
  border: 1px solid #c7d2fe;
  border-radius: 9px;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.mc-card.is-answered {
  opacity: 0.85;
  border-color: var(--border);
}

.mc-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  margin-bottom: 3px;
}

.mc-prompt {
  font-size: 12px;
  font-weight: 650;
  color: var(--text);
}

.mc-options {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.mc-opt {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  cursor: pointer;
}

.mc-opt.is-picked {
  border-color: var(--accent);
  background: #f5f7ff;
}

.mc-opt__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: 11.5px;
}

.mc-opt__desc {
  font-size: 10.5px;
  color: var(--text-muted);
}

.rec-pill {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 4px;
  background: #d1fae5;
  color: #065f46;
  font-size: 9.5px;
  font-weight: 700;
}

.mc-custom-input {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--accent);
  border-radius: 7px;
  font-size: 11.5px;
}

.mc-card__foot {
  display: flex;
  justify-content: flex-end;
}

.mc-submit-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: none;
  border-radius: 7px;
  background: var(--accent);
  color: #fff;
  font-size: 11.5px;
  font-weight: 650;
}

.mc-answered-note {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--success);
}

.copilot-thinking {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.copilot-composer-wrap {
  position: relative;
  border-top: 1px solid var(--border);
  background: var(--surface);
}

.mention-popover {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: calc(100% + 6px);
  z-index: 30;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  box-shadow:
    0 14px 32px -12px rgba(15, 23, 42, 0.24),
    0 2px 6px rgba(15, 23, 42, 0.06);
  overflow: hidden;
}

.mention-popover__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  font-size: 10px;
}

.mention-popover__title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--accent-strong);
}

.mention-popover__hint {
  color: var(--text-muted);
}

.mention-popover__empty {
  padding: 12px 10px;
  font-size: 11.5px;
  color: var(--text-muted);
  text-align: center;
}

.mention-popover__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px;
}

.mention-option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.mention-option.is-active,
.mention-option:hover {
  background: #f5f7ff;
  border-color: #c7d2fe;
}

.mention-option__icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: #ecfdf5;
  color: #059669;
  flex-shrink: 0;
  margin-top: 1px;
}

.mention-option__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.mention-option__top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.mention-option__label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}

.mention-option__badge {
  padding: 0 5px;
  border-radius: 4px;
  background: #ecfdf5;
  color: #047857;
  font-size: 10px;
  font-weight: 650;
}

.mention-option__connected {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  font-size: 10px;
  font-weight: 650;
  color: var(--success);
}

.mention-option__desc {
  font-size: 11px;
  line-height: 1.35;
  color: var(--text-muted);
}

.composer-sources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px 10px 0;
}

.source-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 5px 2px 7px;
  border-radius: 7px;
  font-size: 11px;
  line-height: 1.3;
}

.source-chip--ekb {
  border: 1px solid #a7f3d0;
  background: #ecfdf5;
  color: #047857;
}

.source-chip__meta {
  font-size: 10px;
  opacity: 0.85;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-chip__remove {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: currentColor;
  cursor: pointer;
  opacity: 0.7;
}

.source-chip__remove:hover {
  opacity: 1;
  background: rgba(4, 120, 87, 0.12);
}

.msg-source-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  padding: 1px 6px;
  border: 1px solid #a7f3d0;
  border-radius: var(--radius-pill);
  background: #ecfdf5;
  color: #047857;
  font-size: 9.5px;
  font-weight: 700;
}

.copilot-composer {
  display: flex;
  gap: 6px;
  padding: 8px 10px;
  background: var(--surface);
}

.copilot-composer input {
  flex: 1;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  font-size: 12px;
}

.send-btn,
.stop-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
}

.stop-btn {
  background: var(--danger);
}

.tool-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 4px;
}

.tool-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.tool-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: none;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: var(--surface-muted);
  color: var(--text-secondary);
  cursor: pointer;
}

.trace-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
}

.trace-toggle-btn:hover {
  border-color: #c7d2fe;
  color: var(--accent-strong);
}

.trace-detail-list {
  margin: 0;
  padding: 6px 8px;
  list-style: none;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.trace-detail-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: 10.5px;
  color: var(--text-secondary);
}

.trace-detail-item code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: var(--accent-strong);
}

.proposal-pill-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid #a7f3d0;
  background: #ecfdf5;
  color: #065f46;
  font-size: 11px;
  font-weight: 600;
}

.proposal-pill-bar__info {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.proposal-pill-bar__btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  padding: 2px 7px;
  border: none;
  border-radius: 6px;
  background: #059669;
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 650;
  cursor: pointer;
}

.proposal-pill-bar__btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px 10px;
  border-top: 1px solid var(--border);
  background: var(--surface-soft);
}

.quick-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}

.quick-chip:hover:not(:disabled) {
  border-color: #a5b4fc;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.quick-chip:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.tool-chip--completed {
  background: var(--success-soft);
  color: var(--success);
}

.tool-chip--error {
  background: #fef2f2;
  color: var(--danger);
}

.msg--streaming {
  border-style: dashed;
}

.msg-body--stream {
  white-space: pre-wrap;
}

.reasoning-box {
  margin: 4px 0 6px;
  padding: 6px 8px;
  border-left: 2px solid var(--border-strong);
  border-radius: 4px;
  background: var(--surface-soft);
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
}

.live-steps {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 4px 0 6px;
}

.live-step {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  padding: 3px 7px;
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--text-secondary);
}

.live-step--running {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.live-step--completed {
  background: var(--success-soft);
  color: var(--success);
}

.live-step--error {
  background: #fef2f2;
  color: var(--danger);
}

.live-step__kind {
  font-size: 9.5px;
  text-transform: uppercase;
  font-weight: 700;
  opacity: 0.8;
}

.live-step__name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}

.live-step__summary {
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
