<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Columns3,
  Database,
  Eye,
  FolderTree,
  LayoutDashboard,
  Loader2,
  Radio,
  RotateCw,
  Search,
  Sparkles,
  Table2,
  X,
} from 'lucide-vue-next'
import OpenMetadataDomainTree from '@/components/OpenMetadataDomainTree.vue'
import { useConsoleStore } from '@/stores/console'
import type {
  ExpertDetail,
  OpenMetadataDataset,
  OpenMetadataDatasetType,
  OpenMetadataDomain,
  SchemaInferingConflict,
  SchemaInferingDecision,
  SchemaInferingInput,
} from '@/types'

const props = defineProps<{
  domainId: string
  domainName: string
}>()

const emit = defineEmits<{
  close: []
  applied: [expert: ExpertDetail]
}>()

interface RowResolution {
  decision: SchemaInferingDecision | 'none'
  userMeaning: string
}

const store = useConsoleStore()

const step = ref<1 | 2>(1)
const selectedDomainId = ref<string | null>(null)
const expandedDomainIds = ref<Set<string>>(new Set())
const domainQuery = ref('')
const datasetQuery = ref('')
const selectedDatasetsMap = ref<Record<string, OpenMetadataDataset>>({})

const conflicts = ref<SchemaInferingConflict[]>([])
const resolutions = ref<Record<string, RowResolution>>({})
const loadingConflicts = ref(false)
const applying = ref(false)
const previewError = ref<string | null>(null)
const applyError = ref<string | null>(null)

const domains = computed(() => store.openMetadataDomains)
const domainsLoading = computed(() => store.openMetadataDomainsLoading)
const domainsError = computed(() => store.openMetadataDomainsError)

interface DomainIndexEntry {
  domain: OpenMetadataDomain
  ancestors: OpenMetadataDomain[]
  subtreeIds: Set<string>
}

const domainIndex = computed(() => {
  const map = new Map<string, DomainIndexEntry>()

  function walk(nodes: OpenMetadataDomain[], ancestors: OpenMetadataDomain[]): Set<string> {
    const collected = new Set<string>()
    for (const node of nodes) {
      const childIds = walk(node.children, [...ancestors, node])
      const subtreeIds = new Set<string>([node.id, ...childIds])
      map.set(node.id, { domain: node, ancestors, subtreeIds })
      for (const id of subtreeIds) {
        collected.add(id)
      }
    }
    return collected
  }

  walk(domains.value, [])
  return map
})

const totalDomainCount = computed(() => domainIndex.value.size)

const allExpandableIds = computed(() => {
  const ids: string[] = []
  for (const { domain } of domainIndex.value.values()) {
    if (domain.children.length > 0) ids.push(domain.id)
  }
  return ids
})

const allExpanded = computed(
  () =>
    allExpandableIds.value.length > 0 &&
    allExpandableIds.value.every((id) => expandedDomainIds.value.has(id)),
)

const filteredDomainTree = computed(() => {
  const query = domainQuery.value.trim().toLowerCase()
  if (!query) return domains.value

  function filterNodes(nodes: OpenMetadataDomain[]): OpenMetadataDomain[] {
    const result: OpenMetadataDomain[] = []
    for (const node of nodes) {
      const filteredChildren = filterNodes(node.children)
      const selfMatches =
        node.name.toLowerCase().includes(query) ||
        node.fullyQualifiedName.toLowerCase().includes(query) ||
        node.description.toLowerCase().includes(query)
      if (selfMatches || filteredChildren.length > 0) {
        result.push({
          ...node,
          children: selfMatches ? node.children : filteredChildren,
        })
      }
    }
    return result
  }

  return filterNodes(domains.value)
})

const effectiveExpandedIds = computed(() => {
  if (!domainQuery.value.trim()) return expandedDomainIds.value
  const expanded = new Set<string>()
  function collectParents(nodes: OpenMetadataDomain[]): void {
    for (const node of nodes) {
      if (node.children.length > 0) {
        expanded.add(node.id)
        collectParents(node.children)
      }
    }
  }
  collectParents(filteredDomainTree.value)
  return expanded
})

const selectedDomainEntry = computed(() =>
  selectedDomainId.value ? (domainIndex.value.get(selectedDomainId.value) ?? null) : null,
)

const selectedDomain = computed(() => selectedDomainEntry.value?.domain ?? null)

const selectedDomainBreadcrumb = computed(() => {
  const entry = selectedDomainEntry.value
  if (!entry) return []
  return [...entry.ancestors, entry.domain]
})

const currentDomainDatasets = computed<OpenMetadataDataset[]>(() => {
  if (!selectedDomainId.value) return []
  return store.openMetadataDatasetsByDomain[selectedDomainId.value] ?? []
})

const currentDatasetsLoading = computed(() =>
  selectedDomainId.value
    ? Boolean(store.openMetadataDatasetsLoading[selectedDomainId.value])
    : false,
)

const currentDatasetsError = computed(() =>
  selectedDomainId.value ? (store.openMetadataDatasetsErrors[selectedDomainId.value] ?? null) : null,
)

const filteredDatasets = computed(() => {
  const query = datasetQuery.value.trim().toLowerCase()
  if (!query) return currentDomainDatasets.value
  return currentDomainDatasets.value.filter(
    (dataset) =>
      dataset.name.toLowerCase().includes(query) ||
      dataset.fullyQualifiedName.toLowerCase().includes(query) ||
      dataset.description.toLowerCase().includes(query) ||
      dataset.serviceType.toLowerCase().includes(query) ||
      dataset.columns.some((col) => col.toLowerCase().includes(query)),
  )
})

const selectedDatasets = computed(() => Object.values(selectedDatasetsMap.value))
const selectedDatasetIds = computed(() => Object.keys(selectedDatasetsMap.value))

const selectedDomainGroupCount = computed(() => {
  const uniqueDomains = new Set(selectedDatasets.value.map((dataset) => dataset.domainId))
  return uniqueDomains.size
})

const selectedCountByDomain = computed(() => {
  const counts: Record<string, number> = {}
  const picked = selectedDatasets.value
  if (picked.length === 0) return counts
  for (const [id, entry] of domainIndex.value.entries()) {
    const count = picked.filter((dataset) => entry.subtreeIds.has(dataset.domainId)).length
    if (count > 0) {
      counts[id] = count
    }
  }
  return counts
})

const allVisibleDatasetsSelected = computed(
  () =>
    filteredDatasets.value.length > 0 &&
    filteredDatasets.value.every((dataset) => Boolean(selectedDatasetsMap.value[dataset.id])),
)

const resolvedCount = computed(
  () => conflicts.value.filter((conflict) => isResolved(conflict)).length,
)

const allResolved = computed(() =>
  conflicts.value.every((conflict) => isResolved(conflict)),
)

const canConfirm = computed(
  () => conflicts.value.length === 0 || allResolved.value,
)

watch(
  domains,
  (list) => {
    if (list.length > 0 && expandedDomainIds.value.size === 0) {
      const initial = new Set<string>()
      for (const root of list) {
        if (root.children.length > 0) {
          initial.add(root.id)
          for (const child of root.children) {
            if (child.children.length > 0) {
              initial.add(child.id)
            }
          }
        }
      }
      expandedDomainIds.value = initial
    }
  },
  { immediate: true },
)

function toggleExpandDomain(domainId: string): void {
  const next = new Set(expandedDomainIds.value)
  if (next.has(domainId)) {
    next.delete(domainId)
  } else {
    next.add(domainId)
  }
  expandedDomainIds.value = next
}

function toggleExpandAll(): void {
  if (allExpanded.value) {
    expandedDomainIds.value = new Set()
  } else {
    expandedDomainIds.value = new Set(allExpandableIds.value)
  }
}

function selectDomain(domain: OpenMetadataDomain): void {
  if (applying.value || loadingConflicts.value) return
  selectedDomainId.value = domain.id
  datasetQuery.value = ''
  if (domain.children.length > 0 && !expandedDomainIds.value.has(domain.id)) {
    const next = new Set(expandedDomainIds.value)
    next.add(domain.id)
    expandedDomainIds.value = next
  }
  void store.ensureOpenMetadataDatasets(domain.id)
}

function retryDomains(): void {
  void store.ensureOpenMetadataDomains(true)
  if (selectedDomainId.value) {
    void store.ensureOpenMetadataDatasets(selectedDomainId.value, true)
  }
}

function retryCurrentDatasets(): void {
  if (!selectedDomainId.value) return
  void store.ensureOpenMetadataDatasets(selectedDomainId.value, true)
}

function isDatasetSelected(datasetId: string): boolean {
  return Boolean(selectedDatasetsMap.value[datasetId])
}

function toggleDataset(dataset: OpenMetadataDataset): void {
  if (applying.value || loadingConflicts.value) return
  previewError.value = null
  const next = { ...selectedDatasetsMap.value }
  if (next[dataset.id]) {
    delete next[dataset.id]
  } else {
    next[dataset.id] = dataset
  }
  selectedDatasetsMap.value = next
}

function removeSelectedDataset(datasetId: string): void {
  if (applying.value || loadingConflicts.value) return
  const next = { ...selectedDatasetsMap.value }
  delete next[datasetId]
  selectedDatasetsMap.value = next
}

function clearAllSelectedDatasets(): void {
  if (applying.value || loadingConflicts.value) return
  selectedDatasetsMap.value = {}
}

function toggleSelectVisibleDatasets(): void {
  if (applying.value || loadingConflicts.value || filteredDatasets.value.length === 0) return
  previewError.value = null
  const next = { ...selectedDatasetsMap.value }
  if (allVisibleDatasetsSelected.value) {
    for (const dataset of filteredDatasets.value) {
      delete next[dataset.id]
    }
  } else {
    for (const dataset of filteredDatasets.value) {
      next[dataset.id] = dataset
    }
  }
  selectedDatasetsMap.value = next
}

function datasetTypeIcon(type: OpenMetadataDatasetType) {
  switch (type) {
    case 'View':
      return Eye
    case 'Topic':
      return Radio
    case 'Dashboard':
      return LayoutDashboard
    default:
      return Table2
  }
}

function initResolutions(list: SchemaInferingConflict[]): void {
  const next: Record<string, RowResolution> = {}
  for (const conflict of list) {
    next[conflict.id] = { decision: 'none', userMeaning: '' }
  }
  resolutions.value = next
}

function isResolved(conflict: SchemaInferingConflict): boolean {
  const resolution = resolutions.value[conflict.id]
  if (!resolution) return false
  if (resolution.decision === 'existing' || resolution.decision === 'new') return true
  return resolution.decision === 'user' && resolution.userMeaning.trim().length > 0
}

function isDimmed(conflict: SchemaInferingConflict, column: 'existing' | 'new' | 'user'): boolean {
  const resolution = resolutions.value[conflict.id]
  if (!resolution || resolution.decision === 'none') return false
  if (resolution.decision === 'existing') return column !== 'existing'
  if (resolution.decision === 'new') return column !== 'new'
  return column !== 'user'
}

function accept(conflictId: string, decision: 'existing' | 'new'): void {
  if (applying.value) return
  const resolution = resolutions.value[conflictId]
  if (!resolution) return
  applyError.value = null
  resolution.decision = decision
  resolution.userMeaning = ''
}

function handleUserInput(conflictId: string, event: Event): void {
  if (applying.value) return
  const resolution = resolutions.value[conflictId]
  if (!resolution) return
  const value = (event.target as HTMLTextAreaElement).value
  applyError.value = null
  resolution.userMeaning = value
  if (value.trim().length > 0) {
    resolution.decision = 'user'
  } else if (resolution.decision === 'user') {
    resolution.decision = 'none'
  }
}

function cancelResolution(conflictId: string): void {
  if (applying.value) return
  const resolution = resolutions.value[conflictId]
  if (!resolution) return
  applyError.value = null
  resolution.decision = 'none'
  resolution.userMeaning = ''
}

async function goReview(): Promise<void> {
  if (selectedDatasetIds.value.length === 0 || loadingConflicts.value) return
  loadingConflicts.value = true
  previewError.value = null
  try {
    const result = await store.previewSchemaInfering(props.domainId, [...selectedDatasetIds.value])
    conflicts.value = result
    initResolutions(result)
    step.value = 2
  } catch (error) {
    previewError.value =
      error instanceof Error
        ? error.message
        : 'Unable to analyze the selected OpenMetadata datasets.'
  } finally {
    loadingConflicts.value = false
  }
}

function goBack(): void {
  if (applying.value) return
  applyError.value = null
  step.value = 1
}

function goToStep(target: 1 | 2): void {
  if (applying.value) return
  if (target === 1) {
    step.value = 1
    applyError.value = null
  }
}

async function handleConfirm(): Promise<void> {
  if (applying.value || !canConfirm.value) return
  applying.value = true
  applyError.value = null
  const input: SchemaInferingInput = {
    datasetIds: [...selectedDatasetIds.value],
    resolutions: conflicts.value.map((conflict) => {
      const resolution = resolutions.value[conflict.id]
      return {
        conflictId: conflict.id,
        decision: resolution.decision === 'none' ? 'existing' : resolution.decision,
        userMeaning:
          resolution.decision === 'user' ? resolution.userMeaning.trim() : undefined,
      }
    }),
  }
  try {
    const updated = await store.applySchemaInfering(props.domainId, input)
    emit('applied', updated)
  } catch (error) {
    applyError.value =
      error instanceof Error ? error.message : 'Unable to apply the inferred glossary.'
  } finally {
    applying.value = false
  }
}

function handleClose(): void {
  if (applying.value) return
  emit('close')
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    handleClose()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  void store.ensureOpenMetadataDomains()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div class="wizard-overlay" role="presentation" @mousedown.self="handleClose">
      <div
        class="wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="schema-wizard-title"
      >
        <header class="wizard__header">
          <div class="wizard__heading">
            <span class="wizard__icon" aria-hidden="true">
              <Sparkles :size="20" />
            </span>
            <div>
              <p class="eyebrow">Schema Infering</p>
              <h2 id="schema-wizard-title" class="wizard__title">
                Schema Infering · {{ domainName }}
              </h2>
              <p class="wizard__subtitle">
                Browse OpenMetadata domains, expand a domain to pick datasets for infering, then
                resolve any semantic conflicts with the existing {{ domainName }} ontology.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="wizard__close"
            aria-label="Close dialog"
            :disabled="applying"
            @click="handleClose"
          >
            <X :size="18" />
          </button>
        </header>

        <div class="wizard__steps" role="tablist" aria-label="Schema infering steps">
          <button
            type="button"
            role="tab"
            class="wizard-step"
            :class="{ 'is-active': step === 1, 'is-done': step === 2 }"
            :aria-selected="step === 1"
            @click="goToStep(1)"
          >
            <span class="wizard-step__num">
              <Check v-if="step === 2" :size="12" :stroke-width="3" />
              <template v-else>1</template>
            </span>
            OpenMetadata
          </button>
          <span class="wizard-step__line" aria-hidden="true"></span>
          <button
            type="button"
            role="tab"
            class="wizard-step"
            :class="{ 'is-active': step === 2 }"
            :aria-selected="step === 2"
            :disabled="step === 1 || applying"
            @click="step = 2"
          >
            <span class="wizard-step__num">2</span>
            Review conflicts
          </button>
        </div>

        <div class="wizard__body">
          <div v-if="step === 1" class="step-panel">
            <div class="step-intro step-intro--row">
              <div>
                <h3>Select OpenMetadata datasets</h3>
                <p>
                  Choose a domain from the OpenMetadata hierarchy to expand its datasets, then
                  select the datasets whose schemas should be inferred for this ontology.
                </p>
              </div>
              <div class="om-source-bar">
                <span class="om-source-pill">
                  <span class="om-source-pill__dot" aria-hidden="true"></span>
                  OpenMetadata
                </span>
                <button
                  type="button"
                  class="om-refresh-btn"
                  title="Refresh domains from OpenMetadata"
                  :disabled="domainsLoading || loadingConflicts"
                  @click="retryDomains"
                >
                  <RotateCw :size="13" :class="{ spin: domainsLoading }" />
                  Refresh
                </button>
              </div>
            </div>

            <div v-if="domainsLoading && domains.length === 0" class="wizard-state" aria-busy="true">
              <Loader2 :size="20" class="spin" />
              <p class="wizard-state__title">Loading domains from OpenMetadata…</p>
              <p class="wizard-state__text">
                Fetching domain hierarchy and dataset counts from OpenMetadata.
              </p>
            </div>

            <div v-else-if="domainsError && domains.length === 0" class="wizard-state" role="alert">
              <span class="wizard-state__icon wizard-state__icon--error" aria-hidden="true">
                <AlertCircle :size="20" />
              </span>
              <p class="wizard-state__title">Unable to load OpenMetadata domains</p>
              <p class="wizard-state__text">{{ domainsError }}</p>
              <button type="button" class="wizard-state__btn" @click="retryDomains">
                <RotateCw :size="14" />
                Retry
              </button>
            </div>

            <div v-else-if="domains.length === 0" class="wizard-state">
              <span class="wizard-state__icon" aria-hidden="true">
                <FolderTree :size="20" />
              </span>
              <p class="wizard-state__title">No OpenMetadata domains found</p>
              <p class="wizard-state__text">
                Configure domains and datasets in OpenMetadata before running schema infering.
              </p>
            </div>

            <template v-else>
              <div class="om-explorer">
                <aside class="om-tree-pane" aria-label="OpenMetadata domain hierarchy">
                  <div class="om-pane-head">
                    <div class="om-pane-head__title">
                      <FolderTree :size="14" />
                      <span>Domain hierarchy</span>
                      <span class="om-count-chip">{{ totalDomainCount }}</span>
                    </div>
                    <button
                      v-if="allExpandableIds.length > 0"
                      type="button"
                      class="om-link-btn"
                      @click="toggleExpandAll"
                    >
                      {{ allExpanded ? 'Collapse all' : 'Expand all' }}
                    </button>
                  </div>

                  <div class="om-search-box">
                    <Search :size="13" aria-hidden="true" />
                    <input
                      v-model="domainQuery"
                      type="search"
                      placeholder="Filter domains…"
                      aria-label="Filter OpenMetadata domains"
                    />
                  </div>

                  <div class="om-tree-scroll">
                    <OpenMetadataDomainTree
                      v-if="filteredDomainTree.length > 0"
                      :nodes="filteredDomainTree"
                      :selected-domain-id="selectedDomainId"
                      :expanded-ids="effectiveExpandedIds"
                      :selected-count-by-domain="selectedCountByDomain"
                      :disabled="loadingConflicts"
                      @select="selectDomain"
                      @toggle-expand="toggleExpandDomain"
                    />
                    <div v-else class="om-tree-empty">
                      <p>No domains match “{{ domainQuery }}”.</p>
                    </div>
                  </div>
                </aside>

                <section class="om-dataset-pane" aria-label="Datasets in selected domain">
                  <div v-if="!selectedDomain" class="om-dataset-placeholder">
                    <span class="om-dataset-placeholder__icon" aria-hidden="true">
                      <Database :size="22" />
                    </span>
                    <p class="om-dataset-placeholder__title">
                      Select a domain to expand its datasets
                    </p>
                    <p class="om-dataset-placeholder__text">
                      Pick any domain or sub-domain from the OpenMetadata hierarchy on the left to
                      inspect its datasets and choose schemas to infer from.
                    </p>
                    <div class="om-quick-domains">
                      <button
                        v-for="root in domains"
                        :key="root.id"
                        type="button"
                        class="om-quick-domain-chip"
                        @click="selectDomain(root)"
                      >
                        {{ root.name }}
                        <span>{{ root.datasetCount }}</span>
                      </button>
                    </div>
                  </div>

                  <template v-else>
                    <div class="om-domain-banner">
                      <nav class="om-breadcrumb" aria-label="Domain hierarchy path">
                        <span class="om-breadcrumb__root">OpenMetadata</span>
                        <template v-for="(crumb, index) in selectedDomainBreadcrumb" :key="crumb.id">
                          <ChevronRight :size="12" class="om-breadcrumb__sep" aria-hidden="true" />
                          <button
                            v-if="index < selectedDomainBreadcrumb.length - 1"
                            type="button"
                            class="om-breadcrumb__link"
                            @click="selectDomain(crumb)"
                          >
                            {{ crumb.name }}
                          </button>
                          <span v-else class="om-breadcrumb__current">{{ crumb.name }}</span>
                        </template>
                      </nav>

                      <div class="om-domain-banner__title-row">
                        <h4>{{ selectedDomain.name }}</h4>
                        <span class="om-type-pill">{{ selectedDomain.domainType }}</span>
                        <span class="om-owner-meta">Owner: {{ selectedDomain.owner }}</span>
                      </div>
                      <p class="om-domain-banner__desc">{{ selectedDomain.description }}</p>
                    </div>

                    <div class="om-dataset-toolbar">
                      <div class="om-search-box om-search-box--dataset">
                        <Search :size="13" aria-hidden="true" />
                        <input
                          v-model="datasetQuery"
                          type="search"
                          :placeholder="`Filter datasets in ${selectedDomain.name}…`"
                          aria-label="Filter datasets in selected domain"
                        />
                      </div>
                      <div class="om-dataset-toolbar__right">
                        <span class="om-dataset-count">
                          {{ filteredDatasets.length }}
                          {{ filteredDatasets.length === 1 ? 'dataset' : 'datasets' }}
                        </span>
                        <button
                          v-if="filteredDatasets.length > 0"
                          type="button"
                          class="om-select-all-btn"
                          :disabled="loadingConflicts || currentDatasetsLoading"
                          @click="toggleSelectVisibleDatasets"
                        >
                          {{ allVisibleDatasetsSelected ? 'Deselect all' : 'Select all' }}
                        </button>
                      </div>
                    </div>

                    <div
                      v-if="currentDatasetsLoading"
                      class="om-dataset-state"
                      aria-busy="true"
                    >
                      <Loader2 :size="18" class="spin" />
                      <p class="om-dataset-state__title">
                        Loading datasets for {{ selectedDomain.name }}…
                      </p>
                      <p class="om-dataset-state__text">
                        Fetching dataset schemas from OpenMetadata.
                      </p>
                    </div>

                    <div v-else-if="currentDatasetsError" class="om-dataset-state" role="alert">
                      <span class="wizard-state__icon wizard-state__icon--error" aria-hidden="true">
                        <AlertCircle :size="18" />
                      </span>
                      <p class="om-dataset-state__title">Unable to load datasets</p>
                      <p class="om-dataset-state__text">{{ currentDatasetsError }}</p>
                      <button type="button" class="wizard-state__btn" @click="retryCurrentDatasets">
                        <RotateCw :size="13" />
                        Retry
                      </button>
                    </div>

                    <div v-else-if="filteredDatasets.length === 0" class="om-dataset-state">
                      <span class="wizard-state__icon" aria-hidden="true">
                        <Database :size="18" />
                      </span>
                      <p class="om-dataset-state__title">
                        {{
                          datasetQuery.trim()
                            ? 'No matching datasets'
                            : 'No datasets under this domain'
                        }}
                      </p>
                      <p class="om-dataset-state__text">
                        {{
                          datasetQuery.trim()
                            ? 'Try a different keyword or clear the dataset filter.'
                            : 'Select another domain from the hierarchy to explore available datasets.'
                        }}
                      </p>
                    </div>

                    <div v-else class="om-dataset-list">
                      <button
                        v-for="dataset in filteredDatasets"
                        :key="dataset.id"
                        type="button"
                        class="dataset-card"
                        :class="{ 'is-selected': isDatasetSelected(dataset.id) }"
                        :aria-pressed="isDatasetSelected(dataset.id)"
                        :disabled="loadingConflicts"
                        @click="toggleDataset(dataset)"
                      >
                        <span class="dataset-card__check" aria-hidden="true">
                          <Check
                            v-if="isDatasetSelected(dataset.id)"
                            :size="13"
                            :stroke-width="3"
                          />
                        </span>
                        <span class="dataset-card__body">
                          <span class="dataset-card__head">
                            <component
                              :is="datasetTypeIcon(dataset.entityType)"
                              :size="14"
                              class="dataset-card__type-icon"
                              aria-hidden="true"
                            />
                            <span class="dataset-card__name">{{ dataset.name }}</span>
                            <span
                              class="dataset-badge"
                              :class="`dataset-badge--${dataset.entityType.toLowerCase()}`"
                            >
                              {{ dataset.entityType }}
                            </span>
                            <span class="dataset-badge dataset-badge--service">
                              {{ dataset.serviceType }}
                            </span>
                            <span
                              v-if="selectedDomain.children.length > 0"
                              class="dataset-badge dataset-badge--subdomain"
                            >
                              {{ dataset.domainPath[dataset.domainPath.length - 1] }}
                            </span>
                          </span>

                          <code class="dataset-card__fqn">{{ dataset.fullyQualifiedName }}</code>
                          <span class="dataset-card__desc">{{ dataset.description }}</span>

                          <span class="dataset-card__schema">
                            <span class="dataset-card__col-count">
                              <Columns3 :size="12" aria-hidden="true" />
                              {{ dataset.columnCount }} columns
                            </span>
                            <span
                              v-for="col in dataset.columns.slice(0, 4)"
                              :key="col"
                              class="dataset-col-chip"
                            >
                              {{ col }}
                            </span>
                            <span
                              v-if="dataset.columnCount > 4"
                              class="dataset-col-chip dataset-col-chip--more"
                            >
                              +{{ dataset.columnCount - 4 }}
                            </span>
                          </span>
                        </span>
                      </button>
                    </div>
                  </template>
                </section>
              </div>

              <div v-if="selectedDatasets.length > 0" class="selected-tray">
                <div class="selected-tray__head">
                  <span class="selected-tray__label">
                    Selected for infering ({{ selectedDatasets.length }})
                  </span>
                  <button
                    type="button"
                    class="om-link-btn"
                    :disabled="loadingConflicts"
                    @click="clearAllSelectedDatasets"
                  >
                    Clear all
                  </button>
                </div>
                <div class="selected-tray__chips">
                  <span
                    v-for="dataset in selectedDatasets"
                    :key="dataset.id"
                    class="selected-chip"
                  >
                    <component :is="datasetTypeIcon(dataset.entityType)" :size="12" />
                    <span class="selected-chip__name">{{ dataset.name }}</span>
                    <span class="selected-chip__domain">
                      {{ dataset.domainPath[dataset.domainPath.length - 1] }}
                    </span>
                    <button
                      type="button"
                      class="selected-chip__remove"
                      :aria-label="`Remove ${dataset.name}`"
                      :disabled="loadingConflicts"
                      @click="removeSelectedDataset(dataset.id)"
                    >
                      <X :size="12" />
                    </button>
                  </span>
                </div>
              </div>
            </template>

            <p v-if="previewError" class="wizard-alert" role="alert">
              <AlertCircle :size="15" />
              {{ previewError }}
            </p>
          </div>

          <div v-else class="step-panel">
            <div class="step-intro step-intro--row">
              <div>
                <h3>Review semantic conflicts</h3>
                <p>
                  Compare the meaning inferred from the selected OpenMetadata datasets with the
                  existing {{ domainName }} ontology. Accept one side, or write your own
                  definition.
                </p>
              </div>
              <span class="conflict-progress">
                {{ resolvedCount }} / {{ conflicts.length }} resolved
              </span>
            </div>

            <div class="step2-sources">
              <span class="step2-sources__label">Inferred from datasets:</span>
              <span
                v-for="dataset in selectedDatasets"
                :key="dataset.id"
                class="step2-source-chip"
              >
                <component :is="datasetTypeIcon(dataset.entityType)" :size="12" />
                {{ dataset.name }}
              </span>
            </div>

            <div v-if="conflicts.length === 0" class="wizard-state wizard-state--empty">
              <span class="wizard-state__icon wizard-state__icon--success" aria-hidden="true">
                <CheckCircle2 :size="20" />
              </span>
              <p class="wizard-state__title">No meaning conflicts detected</p>
              <p class="wizard-state__text">
                The selected OpenMetadata datasets align with the existing {{ domainName }}
                ontology. You can confirm to finish.
              </p>
            </div>

            <div v-else class="conflict-table-wrap">
              <table class="conflict-table">
                <thead>
                  <tr>
                    <th class="col-glossary">Glossary</th>
                    <th class="col-meaning">Existing meaning</th>
                    <th class="col-meaning">New meaning</th>
                    <th class="col-user">User define meaning</th>
                    <th class="col-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="conflict in conflicts"
                    :key="conflict.id"
                    :class="{ 'is-resolved': isResolved(conflict) }"
                  >
                    <td class="col-glossary">
                      <span class="conflict-term">{{ conflict.term }}</span>
                    </td>
                    <td
                      class="col-meaning"
                      :class="{
                        'is-dimmed': isDimmed(conflict, 'existing'),
                        'is-accepted': resolutions[conflict.id].decision === 'existing',
                      }"
                    >
                      <span
                        v-if="resolutions[conflict.id].decision === 'existing'"
                        class="accepted-flag"
                      >
                        <CheckCircle2 :size="12" />
                        Accepted
                      </span>
                      <p>{{ conflict.existingMeaning }}</p>
                    </td>
                    <td
                      class="col-meaning"
                      :class="{
                        'is-dimmed': isDimmed(conflict, 'new'),
                        'is-accepted': resolutions[conflict.id].decision === 'new',
                      }"
                    >
                      <span
                        v-if="resolutions[conflict.id].decision === 'new'"
                        class="accepted-flag"
                      >
                        <CheckCircle2 :size="12" />
                        Accepted
                      </span>
                      <p>{{ conflict.newMeaning }}</p>
                    </td>
                    <td
                      class="col-user"
                      :class="{
                        'is-dimmed': isDimmed(conflict, 'user'),
                        'is-accepted': resolutions[conflict.id].decision === 'user',
                      }"
                    >
                      <span
                        v-if="resolutions[conflict.id].decision === 'user'"
                        class="accepted-flag"
                      >
                        <CheckCircle2 :size="12" />
                        Custom meaning
                      </span>
                      <textarea
                        class="user-meaning-input"
                        rows="3"
                        placeholder="Write your own meaning…"
                        :value="resolutions[conflict.id].userMeaning"
                        :disabled="
                          resolutions[conflict.id].decision === 'existing' ||
                          resolutions[conflict.id].decision === 'new'
                        "
                        @input="handleUserInput(conflict.id, $event)"
                      ></textarea>
                    </td>
                    <td class="col-action">
                      <div class="action-stack">
                        <button
                          type="button"
                          class="action-btn"
                          :class="{
                            'is-active': resolutions[conflict.id].decision === 'existing',
                          }"
                          :disabled="applying"
                          @click="accept(conflict.id, 'existing')"
                        >
                          Accept existing
                        </button>
                        <button
                          type="button"
                          class="action-btn"
                          :class="{ 'is-active': resolutions[conflict.id].decision === 'new' }"
                          :disabled="applying"
                          @click="accept(conflict.id, 'new')"
                        >
                          Accept new
                        </button>
                        <button
                          type="button"
                          class="action-btn action-btn--cancel"
                          :disabled="
                            applying ||
                            (resolutions[conflict.id].decision === 'none' &&
                              resolutions[conflict.id].userMeaning.length === 0)
                          "
                          @click="cancelResolution(conflict.id)"
                        >
                          Cancel
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p v-if="applyError" class="wizard-alert" role="alert">
              <AlertCircle :size="15" />
              {{ applyError }}
            </p>
          </div>
        </div>

        <footer class="wizard__footer">
          <p class="wizard__footer-hint">
            <template v-if="step === 1">
              {{ selectedDatasetIds.length }}
              {{ selectedDatasetIds.length === 1 ? 'dataset' : 'datasets' }} selected
              <template v-if="selectedDomainGroupCount > 0">
                across {{ selectedDomainGroupCount }}
                {{ selectedDomainGroupCount === 1 ? 'domain' : 'domains' }}
              </template>
            </template>
            <template v-else-if="conflicts.length > 0 && !allResolved">
              Resolve all conflicts to confirm
            </template>
            <template v-else-if="conflicts.length > 0">All conflicts resolved</template>
            <template v-else>No conflicts to resolve</template>
          </p>
          <div class="wizard__actions">
            <button
              v-if="step === 2"
              type="button"
              class="btn-ghost wizard__back"
              :disabled="applying"
              @click="goBack"
            >
              <ArrowLeft :size="14" />
              Back
            </button>
            <button
              type="button"
              class="btn-ghost wizard__cancel"
              :disabled="applying"
              @click="handleClose"
            >
              Cancel
            </button>
            <button
              v-if="step === 1"
              type="button"
              class="btn-primary wizard__next"
              :disabled="
                selectedDatasetIds.length === 0 || domainsLoading || loadingConflicts
              "
              @click="goReview"
            >
              <Loader2 v-if="loadingConflicts" :size="15" class="spin" />
              <ArrowRight v-else :size="15" />
              {{ loadingConflicts ? 'Infering…' : 'Review conflicts' }}
            </button>
            <button
              v-else
              type="button"
              class="btn-primary wizard__confirm"
              :disabled="!canConfirm || applying"
              @click="handleConfirm"
            >
              <Loader2 v-if="applying" :size="15" class="spin" />
              <Check v-else :size="15" />
              {{ applying ? 'Applying…' : 'Confirm' }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.wizard-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.46);
  backdrop-filter: blur(6px);
  animation: overlay-in 0.16s ease both;
}

.wizard {
  display: flex;
  flex-direction: column;
  width: min(1140px, 100%);
  max-height: calc(100vh - 48px);
  overflow: hidden;
  background: var(--surface);
  border-radius: 22px;
  box-shadow: 0 28px 70px -16px rgba(15, 23, 42, 0.42);
  animation: modal-in 0.2s ease both;
}

.wizard__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 18px 22px 14px;
  border-bottom: 1px solid var(--border);
}

.wizard__heading {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}

.wizard__icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 56%, #7c3aed 100%);
  color: #fff;
  box-shadow: 0 10px 20px -8px rgba(79, 70, 229, 0.55);
  flex-shrink: 0;
}

.wizard__title {
  margin-top: 1px;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.wizard__subtitle {
  margin-top: 3px;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}

.wizard__close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--text-muted);
  transition:
    background 0.15s ease,
    color 0.15s ease;
  flex-shrink: 0;
}

.wizard__close:hover:not(:disabled) {
  background: var(--surface-muted);
  color: var(--text);
}

.wizard__steps {
  display: flex;
  align-items: stretch;
  gap: 8px;
  padding: 0 22px;
  height: 46px;
  border-bottom: 1px solid var(--border);
  background: linear-gradient(180deg, #fbfcff 0%, #ffffff 100%);
  flex-shrink: 0;
}

.wizard-step {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 600;
  transition: color 0.18s ease;
}

.wizard-step:disabled {
  cursor: default;
  opacity: 0.72;
}

.wizard-step:not(:disabled):hover {
  color: var(--text);
}

.wizard-step__num {
  display: grid;
  place-items: center;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  background: #eef1f7;
  color: #7c8799;
  font-size: 11px;
  font-weight: 700;
  transition:
    background 0.18s ease,
    color 0.18s ease,
    box-shadow 0.18s ease;
}

.wizard-step.is-active {
  color: var(--accent-strong);
}

.wizard-step.is-active .wizard-step__num {
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  color: #fff;
  box-shadow: 0 4px 10px -3px rgba(79, 70, 229, 0.55);
}

.wizard-step.is-done {
  color: #4f46e5;
}

.wizard-step.is-done .wizard-step__num {
  background: #e0e7ff;
  color: #4338ca;
}

.wizard-step.is-active::after {
  content: '';
  position: absolute;
  left: 2px;
  right: 2px;
  bottom: 0;
  height: 2.5px;
  border-radius: 3px 3px 0 0;
  background: linear-gradient(90deg, #4f46e5 0%, #7c3aed 100%);
}

.wizard-step__line {
  width: 28px;
  height: 1px;
  align-self: center;
  background: #dfe5ef;
}

.wizard__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 22px 18px;
}

.step-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.step-intro h3 {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.step-intro p {
  margin-top: 3px;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}

.step-intro--row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.om-source-bar {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.om-source-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  border: 1px solid #d1fae5;
  background: #ecfdf5;
  color: #047857;
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.om-source-pill__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
}

.om-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  transition:
    border-color 0.14s ease,
    background 0.14s ease,
    color 0.14s ease;
}

.om-refresh-btn:hover:not(:disabled) {
  border-color: #a5b4fc;
  background: #f8f9ff;
  color: var(--accent-strong);
}

/* Split Explorer */
.om-explorer {
  display: grid;
  grid-template-columns: 332px minmax(0, 1fr);
  height: 420px;
  border: 1px solid var(--border);
  border-radius: 15px;
  overflow: hidden;
  background: var(--surface);
}

.om-tree-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--border);
  background: #fafbfe;
}

.om-pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 12px 8px;
  flex-shrink: 0;
}

.om-pane-head__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
}

.om-pane-head__title svg {
  color: var(--accent);
}

.om-count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 10.5px;
  font-weight: 700;
}

.om-link-btn {
  border: none;
  background: transparent;
  padding: 2px 4px;
  border-radius: 6px;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.om-link-btn:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.om-search-box {
  position: relative;
  display: flex;
  align-items: center;
  margin: 0 10px 8px;
  flex-shrink: 0;
}

.om-search-box svg {
  position: absolute;
  left: 9px;
  color: var(--text-subtle);
  pointer-events: none;
}

.om-search-box input {
  width: 100%;
  height: 31px;
  padding: 0 10px 0 28px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text);
  font-size: 12px;
  outline: none;
  transition:
    border-color 0.14s ease,
    box-shadow 0.14s ease;
}

.om-search-box input:focus {
  border-color: #818cf8;
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12);
}

.om-search-box input::placeholder {
  color: var(--text-subtle);
}

.om-tree-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 8px 10px;
}

.om-tree-empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}

/* Right Dataset Pane */
.om-dataset-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--surface);
}

.om-dataset-placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 24px;
  text-align: center;
}

.om-dataset-placeholder__icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--accent-soft);
  color: var(--accent);
}

.om-dataset-placeholder__title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
}

.om-dataset-placeholder__text {
  max-width: 390px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
}

.om-quick-domains {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 6px;
}

.om-quick-domain-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: #fbfcff;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  transition:
    border-color 0.14s ease,
    background 0.14s ease,
    color 0.14s ease,
    transform 0.14s ease;
}

.om-quick-domain-chip:hover {
  border-color: #818cf8;
  background: var(--accent-soft);
  color: var(--accent-strong);
  transform: translateY(-1px);
}

.om-quick-domain-chip span {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: #eef1f8;
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 700;
}

.om-quick-domain-chip:hover span {
  background: #fff;
  color: var(--accent-strong);
}

.om-domain-banner {
  padding: 11px 14px 10px;
  border-bottom: 1px solid var(--border);
  background: linear-gradient(180deg, #fbfcff 0%, #ffffff 100%);
  flex-shrink: 0;
}

.om-breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px;
  font-size: 11px;
  color: var(--text-muted);
}

.om-breadcrumb__root {
  font-weight: 600;
  color: var(--text-subtle);
}

.om-breadcrumb__sep {
  color: #cbd5e1;
  flex-shrink: 0;
}

.om-breadcrumb__link {
  border: none;
  background: transparent;
  padding: 1px 4px;
  border-radius: 5px;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.om-breadcrumb__link:hover {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.om-breadcrumb__current {
  padding: 1px 4px;
  color: var(--accent-strong);
  font-weight: 700;
}

.om-domain-banner__title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

.om-domain-banner__title-row h4 {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
}

.om-type-pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background: #eef2ff;
  color: #4338ca;
  font-size: 10.5px;
  font-weight: 650;
}

.om-owner-meta {
  color: var(--text-muted);
  font-size: 11.5px;
}

.om-domain-banner__desc {
  margin-top: 3px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.45;
}

.om-dataset-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: #fcfdff;
  flex-shrink: 0;
}

.om-search-box--dataset {
  flex: 1;
  max-width: 320px;
  margin: 0;
}

.om-dataset-toolbar__right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.om-dataset-count {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.om-select-all-btn {
  height: 27px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  transition:
    border-color 0.14s ease,
    background 0.14s ease,
    color 0.14s ease;
}

.om-select-all-btn:hover:not(:disabled) {
  border-color: #a5b4fc;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.om-dataset-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px 18px;
  text-align: center;
  color: var(--text-secondary);
}

.om-dataset-state__title {
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.om-dataset-state__text {
  max-width: 360px;
  font-size: 12px;
  color: var(--text-muted);
}

.om-dataset-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dataset-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  text-align: left;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    background 0.15s ease,
    transform 0.15s ease;
}

.dataset-card:hover:not(:disabled) {
  border-color: #c7d2fe;
  background: #fbfcff;
  box-shadow: 0 6px 16px -12px rgba(79, 70, 229, 0.42);
}

.dataset-card.is-selected {
  border-color: #818cf8;
  background: linear-gradient(180deg, #f8f9ff 0%, #f1f4ff 100%);
  box-shadow:
    0 0 0 2.5px rgba(99, 102, 241, 0.1),
    0 6px 16px -12px rgba(79, 70, 229, 0.45);
}

.dataset-card:disabled {
  opacity: 0.72;
}

.dataset-card__check {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-top: 2px;
  border: 1.5px solid #cbd5e1;
  border-radius: 6px;
  background: #fff;
  color: #fff;
  flex-shrink: 0;
  transition:
    background 0.15s ease,
    border-color 0.15s ease;
}

.dataset-card.is-selected .dataset-card__check {
  border-color: #4f46e5;
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
}

.dataset-card__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.dataset-card__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.dataset-card__type-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.dataset-card__name {
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
  font-family: var(--font-mono);
}

.dataset-badge {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 650;
  white-space: nowrap;
}

.dataset-badge--table {
  background: #eef2ff;
  color: #4338ca;
}

.dataset-badge--view {
  background: #ecfeff;
  color: #0e7490;
}

.dataset-badge--topic {
  background: #fef3c7;
  color: #b45309;
}

.dataset-badge--dashboard {
  background: #f3e8ff;
  color: #7e22ce;
}

.dataset-badge--service {
  background: #f1f5f9;
  color: #475569;
}

.dataset-badge--subdomain {
  background: #f0f9ff;
  color: #0369a1;
}

.dataset-card__fqn {
  align-self: flex-start;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: #475569;
  font-family: var(--font-mono);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dataset-card__desc {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.45;
}

.dataset-card__schema {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.dataset-card__col-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 600;
  margin-right: 2px;
}

.dataset-col-chip {
  padding: 1px 6px;
  border: 1px solid #e2e8f0;
  border-radius: 5px;
  background: #fff;
  color: #475569;
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.dataset-col-chip--more {
  border-style: dashed;
  color: var(--text-muted);
}

/* Selected Tray */
.selected-tray {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 12px;
  border: 1px solid #dbe2f6;
  border-radius: 12px;
  background: #f8faff;
}

.selected-tray__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.selected-tray__label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--accent-strong);
}

.selected-tray__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 64px;
  overflow-y: auto;
}

.selected-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  padding: 0 6px 0 8px;
  border: 1px solid #c7d2fe;
  border-radius: var(--radius-pill);
  background: #fff;
  color: var(--text);
  font-size: 11.5px;
}

.selected-chip svg {
  color: var(--accent);
  flex-shrink: 0;
}

.selected-chip__name {
  font-family: var(--font-mono);
  font-weight: 600;
}

.selected-chip__domain {
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: #eef2ff;
  color: #4338ca;
  font-size: 10px;
  font-weight: 600;
}

.selected-chip__remove {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
}

.selected-chip__remove:hover:not(:disabled) {
  background: #fee2e2;
  color: #dc2626;
}

/* Step 2 sources summary */
.step2-sources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: #fafbfe;
}

.step2-sources__label {
  font-size: 11.5px;
  font-weight: 650;
  color: var(--text-muted);
}

.step2-source-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid #dbe2f6;
  border-radius: var(--radius-pill);
  background: #fff;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.step2-source-chip svg {
  color: var(--accent);
}

.conflict-progress {
  flex-shrink: 0;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.wizard-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 30px 18px;
  border: 1px dashed var(--border-strong);
  border-radius: 14px;
  background: var(--surface-muted);
  text-align: center;
  color: var(--text-secondary);
}

.wizard-state__icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.wizard-state__icon--error {
  background: var(--danger-soft);
  color: var(--danger);
}

.wizard-state__icon--success {
  background: #e8f8ef;
  color: #15803d;
}

.wizard-state__title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}

.wizard-state__text {
  max-width: 420px;
  font-size: 12px;
  line-height: 1.5;
}

.wizard-state__btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  margin-top: 3px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.conflict-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
}

.conflict-table {
  width: 100%;
  min-width: 960px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

.conflict-table th {
  padding: 9px 11px;
  background: #f8faff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.02em;
  text-align: left;
  text-transform: uppercase;
  border-bottom: 1px solid var(--border);
}

.conflict-table td {
  padding: 10px 11px;
  vertical-align: top;
  border-bottom: 1px solid var(--border);
  transition:
    background 0.16s ease,
    opacity 0.16s ease;
}

.conflict-table tbody tr:last-child td {
  border-bottom: none;
}

.conflict-table .col-glossary {
  width: 15%;
}

.conflict-table .col-meaning {
  width: 22%;
}

.conflict-table .col-user {
  width: 21%;
}

.conflict-table .col-action {
  width: 20%;
}

.conflict-term {
  display: inline-block;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1.45;
}

.col-meaning p {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.conflict-table td.is-dimmed {
  background: #f8f9fb;
}

.conflict-table td.is-dimmed p,
.conflict-table td.is-dimmed .user-meaning-input {
  opacity: 0.42;
  filter: grayscale(0.45);
}

.conflict-table td.is-accepted {
  background: #f5f7ff;
  box-shadow: inset 0 0 0 1px rgba(129, 140, 248, 0.35);
}

.accepted-flag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 5px;
  color: var(--accent-strong);
  font-size: 10.5px;
  font-weight: 650;
}

.user-meaning-input {
  width: 100%;
  min-height: 70px;
  padding: 7px 8px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    opacity 0.16s ease;
}

.user-meaning-input::placeholder {
  color: #98a2b3;
}

.user-meaning-input:focus {
  outline: none;
  border-color: #818cf8;
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.12);
}

.user-meaning-input:disabled {
  cursor: not-allowed;
  background: #f8f9fb;
}

.action-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    color 0.15s ease,
    box-shadow 0.15s ease;
}

.action-btn:hover:not(:disabled) {
  border-color: #a5b4fc;
  background: #f8f9ff;
  color: var(--accent-strong);
}

.action-btn.is-active {
  border-color: #818cf8;
  background: var(--accent-soft);
  color: var(--accent-strong);
  box-shadow: inset 0 0 0 1px rgba(129, 140, 248, 0.35);
}

.action-btn--cancel:hover:not(:disabled) {
  border-color: #fca5a5;
  background: #fff5f5;
  color: #b91c1c;
}

.action-btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.wizard-alert {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 11px;
  border-radius: 10px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 12px;
  line-height: 1.45;
}

.wizard__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 22px;
  border-top: 1px solid var(--border);
  background: #fbfcff;
  flex-shrink: 0;
}

.wizard__footer-hint {
  color: var(--text-muted);
  font-size: 12px;
}

.wizard__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.wizard__back,
.wizard__cancel {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 14px;
  font-size: 12.5px;
}

.wizard__next,
.wizard__confirm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 38px;
  padding: 0 18px;
  font-size: 13px;
}

@media (max-width: 840px) {
  .om-explorer {
    grid-template-columns: 1fr;
    height: auto;
  }

  .om-tree-pane {
    border-right: none;
    border-bottom: 1px solid var(--border);
    max-height: 220px;
  }

  .om-dataset-pane {
    min-height: 280px;
    max-height: 360px;
  }
}

@media (max-width: 760px) {
  .wizard-overlay {
    padding: 12px;
  }

  .wizard {
    max-height: calc(100vh - 24px);
    border-radius: 18px;
  }

  .wizard__header {
    padding: 14px 16px 12px;
  }

  .wizard__steps {
    padding: 0 16px;
  }

  .wizard__body {
    padding: 14px 16px 16px;
  }

  .step-intro--row {
    flex-direction: column;
    gap: 7px;
  }

  .wizard__footer {
    flex-direction: column;
    align-items: stretch;
    gap: 9px;
    padding: 11px 16px;
  }

  .wizard__actions {
    justify-content: flex-end;
  }
}
</style>
