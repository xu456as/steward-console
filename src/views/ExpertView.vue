<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  AlertCircle,
  ArrowLeft,
  Database,
  MousePointerClick,
  Sparkles,
  Table2,
} from 'lucide-vue-next'
import BriefingModal from '@/components/BriefingModal.vue'
import ConceptGraph from '@/components/ConceptGraph.vue'
import GlossaryPanel from '@/components/GlossaryPanel.vue'
import GlossaryTable from '@/components/GlossaryTable.vue'
import SchemaInferingWizard from '@/components/SchemaInferingWizard.vue'
import { useConsoleStore } from '@/stores/console'
import type { ExpertDetail } from '@/types'

const route = useRoute()
const store = useConsoleStore()

const expertId = computed(() => String(route.params.domainId ?? ''))
const expert = computed(() => store.expertCache[expertId.value] ?? null)
const loading = computed(() => !expert.value && !store.expertErrors[expertId.value])
const error = computed(() => store.expertErrors[expertId.value] ?? null)
const selectedId = ref('')
const showTableView = ref(false)

const showBriefingModal = ref(false)
const showInferingWizard = ref(false)

watch(
  expertId,
  (id) => {
    showBriefingModal.value = false
    showInferingWizard.value = false
    showTableView.value = false
    void store.ensureExpert(id)
  },
  { immediate: true },
)

watch(
  expert,
  (value) => {
    if (value) {
      selectedId.value = value.nodes[0]?.id ?? ''
    }
  },
  { immediate: true },
)

function openBriefingModal(): void {
  if (!expert.value) return
  showBriefingModal.value = true
  void store.ensureBriefingMockup(expert.value.id)
}

function closeBriefingModal(): void {
  showBriefingModal.value = false
}

function openInferingWizard(): void {
  if (!expert.value) return
  showInferingWizard.value = true
  void store.ensureOpenMetadataDomains()
}

function closeInferingWizard(): void {
  showInferingWizard.value = false
}

function handleInferingApplied(updated: ExpertDetail): void {
  showInferingWizard.value = false
  if (!updated.nodes.some((node) => node.id === selectedId.value)) {
    selectedId.value = updated.nodes[0]?.id ?? ''
  }
}
</script>

<template>
  <section class="expert-view">
    <div v-if="expert" class="view-bar">
      <p class="view-bar__hint">
        <component :is="showTableView ? Table2 : MousePointerClick" :size="14" />
        {{
          showTableView
            ? 'Browse every glossary term and its related glossaries in one table.'
            : expert.nodes.length > 0
              ? 'Select a concept node to read its glossary definition.'
              : 'The concept map will populate as knowledge is added.'
        }}
      </p>
      <button
        type="button"
        class="view-toggle"
        role="switch"
        :aria-checked="showTableView"
        @click="showTableView = !showTableView"
      >
        <Table2 :size="14" />
        <span>Glossary table</span>
        <span class="switch" :class="{ 'is-on': showTableView }" aria-hidden="true">
          <span class="switch__thumb"></span>
        </span>
      </button>
    </div>

    <div v-if="loading" class="panel graph-skeleton" aria-busy="true" aria-label="Loading ontology">
      <div class="graph-skeleton__header">
        <span class="skeleton graph-skeleton__title"></span>
        <span class="skeleton graph-skeleton__chip"></span>
      </div>
      <div class="graph-skeleton__canvas">
        <span class="skeleton graph-skeleton__node"></span>
        <span class="skeleton graph-skeleton__node graph-skeleton__node--sm"></span>
        <span class="skeleton graph-skeleton__node graph-skeleton__node--sm"></span>
      </div>
    </div>

    <div v-else-if="error" class="panel expert-empty" role="alert">
      <span class="expert-empty__icon"><AlertCircle :size="22" /></span>
      <h2 class="expert-empty__title">Ontology unavailable</h2>
      <p class="expert-empty__message">{{ error }}</p>
      <RouterLink to="/domains/loan" class="expert-empty__link">
        <ArrowLeft :size="15" />
        Back to Loan ontology
      </RouterLink>
    </div>

    <template v-else-if="expert">
      <div v-if="showTableView" class="expert-view__full">
        <div class="table-panel panel">
          <header class="graph-panel__header">
            <div>
              <p class="eyebrow">Glossary</p>
              <h2 class="graph-panel__title">{{ expert.name }} glossary table</h2>
              <p v-if="expert.expectation" class="graph-panel__expectation">
                <strong>Expectation:</strong> {{ expert.expectation }}
              </p>
            </div>
            <span class="chip">{{ expert.glossary.length }} terms</span>
          </header>

          <GlossaryTable
            :expert="expert"
            :selected-id="selectedId"
            @select="selectedId = $event"
          />
        </div>

        <div class="briefing-bar">
          <div class="briefing-bar__actions">
            <button
              type="button"
              class="schema-infering-btn"
              @click="openInferingWizard"
            >
              <Database :size="18" />
              Schema Infering
            </button>
            <button type="button" class="briefing-btn" @click="openBriefingModal">
              <Sparkles :size="17" />
              Briefing
            </button>
          </div>
          <p class="briefing-bar__hint">
            Run schema infering or open the briefing preview for the {{ expert.name }} ontology.
          </p>
        </div>
      </div>

      <div v-else class="expert-view__split">
        <div class="expert-view__main">
          <div class="graph-panel panel">
            <header class="graph-panel__header">
              <div>
                <p class="eyebrow">Concept Map</p>
                <h2 class="graph-panel__title">{{ expert.name }} knowledge graph</h2>
                <p v-if="expert.expectation" class="graph-panel__expectation">
                  <strong>Expectation:</strong> {{ expert.expectation }}
                </p>
              </div>
              <span class="chip">{{ expert.nodes.length }} concepts</span>
            </header>

            <ConceptGraph
              v-if="expert.nodes.length > 0"
              :nodes="expert.nodes"
              :edges="expert.edges"
              :selected-id="selectedId"
              @select="selectedId = $event"
            />
            <div v-else class="graph-blank">
              <span class="graph-blank__icon" aria-hidden="true">
                <Sparkles :size="20" />
              </span>
              <p class="graph-blank__title">No ontology concepts yet</p>
              <p class="graph-blank__text">
                This ontology starts with a clean slate. Use Briefing or Schema Infering to build
                its knowledge base.
              </p>
            </div>

          </div>

          <div class="briefing-bar">
            <div class="briefing-bar__actions">
              <button
                type="button"
                class="schema-infering-btn"
                @click="openInferingWizard"
              >
                <Database :size="18" />
                Schema Infering
              </button>
              <button type="button" class="briefing-btn" @click="openBriefingModal">
                <Sparkles :size="17" />
                Briefing
              </button>
            </div>
            <p class="briefing-bar__hint">
              Run schema infering or open the briefing preview for the {{ expert.name }} ontology.
            </p>
          </div>
        </div>

        <aside class="rail" aria-label="Glossary">
          <GlossaryPanel :expert="expert" :concept-id="selectedId" />
        </aside>
      </div>
    </template>

    <BriefingModal
      v-if="showBriefingModal && expert"
      :ontology-id="expert.id"
      :ontology-name="expert.name"
      @close="closeBriefingModal"
    />

    <SchemaInferingWizard
      v-if="showInferingWizard && expert"
      :domain-id="expert.id"
      :domain-name="expert.name"
      @close="closeInferingWizard"
      @applied="handleInferingApplied"
    />
  </section>
</template>

<style scoped>
.expert-view {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.view-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 30px;
  flex-shrink: 0;
}

.view-bar__hint {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--text-subtle);
}

.view-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition:
    border-color 0.16s ease,
    background 0.16s ease,
    color 0.16s ease;
}

.view-toggle:hover {
  border-color: #c7d2fe;
  background: var(--surface-soft);
  color: var(--text);
}

.view-toggle .switch {
  transform: scale(0.86);
  transform-origin: right center;
  margin-left: -2px;
}

.expert-view__split {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  gap: 16px;
}

.expert-view__full {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.expert-view__main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rail {
  width: 292px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.graph-panel,
.table-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.graph-panel__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 18px 7px;
}

.graph-panel__title {
  margin-top: 2px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.015em;
}

.graph-panel__expectation {
  margin-top: 5px;
  max-width: 560px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-muted);
}

.graph-panel__expectation strong {
  font-weight: 600;
  color: var(--text-secondary);
}

.graph-blank {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
}

.graph-blank__icon {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 14px;
  background: var(--accent-soft);
  color: var(--accent);
}

.graph-blank__title {
  font-size: 15px;
  font-weight: 650;
  color: var(--text);
}

.graph-blank__text {
  max-width: 360px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-muted);
}

.graph-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 18px 12px;
  font-size: 11.5px;
  color: var(--text-subtle);
}

.briefing-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.briefing-bar__actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}

.schema-infering-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  min-width: 184px;
  padding: 0 28px;
  border: none;
  border-radius: var(--radius-pill);
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 52%, #7c3aed 100%);
  color: #fff;
  font-size: 14.5px;
  font-weight: 650;
  box-shadow:
    var(--shadow-accent),
    inset 0 1px 0 rgba(255, 255, 255, 0.22);
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease,
    opacity 0.18s ease,
    filter 0.18s ease;
}

.schema-infering-btn svg {
  color: #fff;
}

.schema-infering-btn:hover {
  transform: translateY(-2px);
  filter: brightness(1.04);
  box-shadow:
    0 18px 34px -8px rgba(79, 70, 229, 0.52),
    inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.briefing-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  min-width: 132px;
  padding: 0 20px;
  border: 1px solid #d5ddfb;
  border-radius: var(--radius-pill);
  background: linear-gradient(180deg, #ffffff 0%, #f3f5ff 100%);
  color: var(--accent-strong);
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: 0 6px 16px -8px rgba(15, 23, 42, 0.18);
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease,
    border-color 0.18s ease,
    background 0.18s ease;
}

.briefing-btn svg {
  color: #7c6cf0;
}

.briefing-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  border-color: #a5b4fc;
  background: #ffffff;
  box-shadow: 0 10px 22px rgba(79, 70, 229, 0.16);
}

.briefing-btn:disabled {
  opacity: 0.78;
}

.briefing-bar__hint {
  font-size: 11.5px;
  color: var(--text-subtle);
}

.briefing-bar__error {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--danger);
}

.graph-skeleton {
  flex: 1;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.graph-skeleton__header {
  display: flex;
  justify-content: space-between;
}

.graph-skeleton__title {
  width: 180px;
  height: 26px;
}

.graph-skeleton__chip {
  width: 92px;
  height: 24px;
  border-radius: 999px;
}

.graph-skeleton__canvas {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
}

.graph-skeleton__node {
  width: 110px;
  height: 110px;
  border-radius: 50%;
}

.graph-skeleton__node--sm {
  width: 82px;
  height: 82px;
}

.expert-empty {
  margin: auto;
  padding: 36px 44px;
  max-width: 440px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}

.expert-empty__icon {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--danger-soft);
  color: var(--danger);
}

.expert-empty__title {
  font-size: 17px;
  font-weight: 650;
}

.expert-empty__message {
  color: var(--text-muted);
  font-size: 13px;
}

.expert-empty__link {
  margin-top: 6px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 16px;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  transition: background 0.18s ease;
}

.expert-empty__link:hover {
  background: var(--accent-strong);
}

.rail-skeleton {
  padding: 22px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  height: 100%;
}

.rail-skeleton__line {
  height: 44px;
  border-radius: 12px;
}

.rail-skeleton__line--title {
  width: 55%;
  height: 24px;
}

.rail-skeleton__line--tall {
  height: 120px;
}

@media (max-width: 1024px) {
  .expert-view {
    min-height: auto;
  }

  .view-bar {
    flex-wrap: wrap;
  }

  .expert-view__split {
    flex-direction: column;
    flex: none;
    min-height: auto;
  }

  .expert-view__full {
    flex: none;
    min-height: auto;
  }

  .expert-view__main {
    flex: none;
    min-height: auto;
  }

  .graph-panel {
    min-height: 460px;
  }

  .table-panel {
    min-height: 360px;
  }

  .rail {
    width: 100%;
  }

  .rail-skeleton {
    height: 240px;
  }
}
</style>
