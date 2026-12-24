<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  Globe,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Table2,
  X,
} from 'lucide-vue-next'
import { studioApi } from '@/api/studioApi'
import { useOpenMetadataStore } from '@/stores/openmetadata'
import type { CatalogDomainNode, CatalogTableSummary } from '@shared'

const props = withDefaults(
  defineProps<{
    selectedTables: string[]
    primaryDomainFqn?: string | null
    saving?: boolean
    mode?: 'scope' | 'ai-draft'
  }>(),
  {
    primaryDomainFqn: null,
    saving: false,
    mode: 'scope',
  },
)

const emit = defineEmits<{
  close: []
  save: [selectedTables: string[]]
}>()

type SelectionState = 'none' | 'partial' | 'all'

interface FlatDomainRow {
  node: CatalogDomainNode
  depth: number
  hasChildren: boolean
  expanded: boolean
  ancestors: CatalogDomainNode[]
}

interface DomainStats {
  total: number
  selected: number
  state: SelectionState
}

interface DomainGroup {
  key: string
  domainFqn: string | null
  name: string
  parentPath: string
  domainType: string | null
  description: string
  tables: CatalogTableSummary[]
  selectedCount: number
  totalCount: number
  domainTotalCount: number
  selectionState: SelectionState
  isPrimary: boolean
  isFilteredSubset: boolean
}

const UNASSIGNED_GROUP_KEY = '__unassigned__'

const omStore = useOpenMetadataStore()
const picked = ref<Set<string>>(new Set(props.selectedTables))
const query = ref('')
const appliedQuery = ref('')
const assetTypeFilter = ref<'all' | 'Table' | 'View'>('all')

const selectedDomainFqn = ref<string | null>(null)
const expandedDomains = ref<Set<string>>(new Set())
const expandedGroupKeys = ref<Set<string>>(new Set())
const allCatalogTables = ref<CatalogTableSummary[]>([])
const catalogIndexLoading = ref(false)

const catalogIndexTables = computed<CatalogTableSummary[]>(() => {
  if (allCatalogTables.value.length === 0) return omStore.tables
  const map = new Map<string, CatalogTableSummary>()
  for (const tbl of allCatalogTables.value) {
    map.set(tbl.fullyQualifiedName, tbl)
  }
  for (const tbl of omStore.tables) {
    if (!map.has(tbl.fullyQualifiedName)) {
      map.set(tbl.fullyQualifiedName, tbl)
    }
  }
  return Array.from(map.values())
})

const domainByFqn = computed(() => {
  const map = new Map<string, { node: CatalogDomainNode; path: CatalogDomainNode[] }>()
  const walk = (nodes: CatalogDomainNode[], path: CatalogDomainNode[]) => {
    for (const n of nodes) {
      const nextPath = [...path, n]
      map.set(n.fullyQualifiedName, { node: n, path: nextPath })
      walk(n.children, nextPath)
    }
  }
  walk(omStore.domains, [])
  return map
})

const orderedDomainFqns = computed<string[]>(() => {
  const order: string[] = []
  const walk = (nodes: CatalogDomainNode[]) => {
    for (const n of nodes) {
      order.push(n.fullyQualifiedName)
      walk(n.children)
    }
  }
  walk(omStore.domains)
  return order
})

const visibleDomainRows = computed<FlatDomainRow[]>(() => {
  const rows: FlatDomainRow[] = []
  const walk = (nodes: CatalogDomainNode[], depth: number, ancestors: CatalogDomainNode[]) => {
    for (const node of nodes) {
      const hasChildren = node.children.length > 0
      const isExpanded = expandedDomains.value.has(node.fullyQualifiedName)
      rows.push({ node, depth, hasChildren, expanded: isExpanded, ancestors })
      if (hasChildren && isExpanded) {
        walk(node.children, depth + 1, [...ancestors, node])
      }
    }
  }
  walk(omStore.domains, 0, [])
  return rows
})

function matchesDomainSubtree(tableDomainFqn: string | null | undefined, domainFqn: string): boolean {
  if (!tableDomainFqn) return false
  const t = tableDomainFqn.toLowerCase()
  const d = domainFqn.toLowerCase()
  return t === d || t.startsWith(`${d}.`)
}

function computeState(selected: number, total: number): SelectionState {
  if (total === 0 || selected === 0) return 'none'
  if (selected >= total) return 'all'
  return 'partial'
}

function tablesInDomain(domainFqn: string): CatalogTableSummary[] {
  return catalogIndexTables.value.filter((t) => matchesDomainSubtree(t.domainFqn, domainFqn))
}

const domainStatsByFqn = computed<Map<string, DomainStats>>(() => {
  const map = new Map<string, DomainStats>()
  for (const fqn of orderedDomainFqns.value) {
    const list = tablesInDomain(fqn)
    const selected = list.filter((t) => picked.value.has(t.fullyQualifiedName)).length
    map.set(fqn, {
      total: list.length,
      selected,
      state: computeState(selected, list.length),
    })
  }
  return map
})

function domainStats(domainFqn: string): DomainStats {
  return domainStatsByFqn.value.get(domainFqn) ?? { total: 0, selected: 0, state: 'none' }
}

const allCatalogSelectedCount = computed(() =>
  catalogIndexTables.value.filter((t) => picked.value.has(t.fullyQualifiedName)).length,
)

const allCatalogState = computed<SelectionState>(() =>
  computeState(allCatalogSelectedCount.value, catalogIndexTables.value.length),
)

const activeDomainMeta = computed(() => {
  if (!selectedDomainFqn.value) return null
  return domainByFqn.value.get(selectedDomainFqn.value) ?? null
})

const activeDomainStats = computed<DomainStats | null>(() => {
  if (!selectedDomainFqn.value) return null
  return domainStats(selectedDomainFqn.value)
})

const activeScopeLabel = computed(() => {
  if (activeDomainMeta.value) return activeDomainMeta.value.node.name
  return 'All OpenMetadata Domains'
})

const filteredTables = computed<CatalogTableSummary[]>(() => {
  const map = new Map<string, CatalogTableSummary>()
  for (const tbl of omStore.tables) {
    map.set(tbl.fullyQualifiedName, tbl)
  }

  const q = appliedQuery.value.trim().toLowerCase()
  if (q) {
    for (const tbl of catalogIndexTables.value) {
      if (selectedDomainFqn.value && !matchesDomainSubtree(tbl.domainFqn, selectedDomainFqn.value)) {
        continue
      }
      const domMeta = tbl.domainFqn ? domainByFqn.value.get(tbl.domainFqn) : null
      const domainHaystack = [
        tbl.domainFqn ?? '',
        tbl.domainName ?? '',
        domMeta?.path.map((n) => n.name).join(' ') ?? '',
        domMeta?.node.description ?? '',
      ]
        .join(' ')
        .toLowerCase()
      if (domainHaystack.includes(q)) {
        map.set(tbl.fullyQualifiedName, tbl)
      }
    }
  }

  let list = Array.from(map.values())
  if (assetTypeFilter.value !== 'all') {
    list = list.filter((t) => t.tableType === assetTypeFilter.value)
  }
  return list
})

const domainGroups = computed<DomainGroup[]>(() => {
  const bucketMap = new Map<string, CatalogTableSummary[]>()
  for (const tbl of filteredTables.value) {
    const key = tbl.domainFqn ?? UNASSIGNED_GROUP_KEY
    const bucket = bucketMap.get(key)
    if (bucket) bucket.push(tbl)
    else bucketMap.set(key, [tbl])
  }

  const orderedKeys: string[] = []
  for (const fqn of orderedDomainFqns.value) {
    if (bucketMap.has(fqn)) orderedKeys.push(fqn)
  }
  for (const key of bucketMap.keys()) {
    if (!orderedKeys.includes(key)) orderedKeys.push(key)
  }

  return orderedKeys.map((key) => {
    const tables = bucketMap.get(key) ?? []
    const isUnassigned = key === UNASSIGNED_GROUP_KEY
    const domainFqn = isUnassigned ? null : key
    const meta = domainFqn ? domainByFqn.value.get(domainFqn) : null
    const parentPath =
      meta && meta.path.length > 1
        ? meta.path
            .slice(0, -1)
            .map((n) => n.name)
            .join(' › ')
        : ''
    const selectedCount = tables.filter((t) => picked.value.has(t.fullyQualifiedName)).length
    const totalCount = tables.length
    const domainTotalCount = domainFqn
      ? catalogIndexTables.value.filter((t) => t.domainFqn === domainFqn).length
      : catalogIndexTables.value.filter((t) => !t.domainFqn).length

    return {
      key,
      domainFqn,
      name: isUnassigned
        ? 'Unassigned Domain'
        : (meta?.node.name ?? tables[0]?.domainName ?? domainFqn ?? 'Domain'),
      parentPath,
      domainType: meta?.node.domainType ?? null,
      description:
        meta?.node.description ??
        (isUnassigned ? 'Datasets not currently assigned to an OpenMetadata domain.' : ''),
      tables,
      selectedCount,
      totalCount,
      domainTotalCount,
      selectionState: computeState(selectedCount, totalCount),
      isPrimary: Boolean(
        props.primaryDomainFqn &&
          domainFqn &&
          (domainFqn.toLowerCase() === props.primaryDomainFqn.toLowerCase() ||
            matchesDomainSubtree(domainFqn, props.primaryDomainFqn)),
      ),
      isFilteredSubset: domainTotalCount > totalCount,
    }
  })
})

const selectedDomainSummary = computed(() => {
  const byDomain = new Map<string, { total: number; selected: number }>()
  for (const tbl of catalogIndexTables.value) {
    if (!tbl.domainFqn) continue
    const entry = byDomain.get(tbl.domainFqn) ?? { total: 0, selected: 0 }
    entry.total += 1
    if (picked.value.has(tbl.fullyQualifiedName)) entry.selected += 1
    byDomain.set(tbl.domainFqn, entry)
  }

  let full = 0
  let partial = 0
  for (const entry of byDomain.values()) {
    if (entry.selected === 0) continue
    if (entry.selected >= entry.total) full += 1
    else partial += 1
  }

  return {
    full,
    partial,
    total: full + partial,
  }
})

const allGroupsExpanded = computed(
  () =>
    domainGroups.value.length > 0 &&
    domainGroups.value.every((g) => expandedGroupKeys.value.has(g.key)),
)

function isGroupExpanded(key: string): boolean {
  return expandedGroupKeys.value.has(key)
}

function toggleGroupExpanded(key: string): void {
  const next = new Set(expandedGroupKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedGroupKeys.value = next
}

function toggleExpandAllGroups(): void {
  if (allGroupsExpanded.value) {
    expandedGroupKeys.value = new Set()
  } else {
    expandedGroupKeys.value = new Set(domainGroups.value.map((g) => g.key))
  }
}

function syncDefaultExpandedGroups(): void {
  if (
    appliedQuery.value.trim().length > 0 ||
    assetTypeFilter.value !== 'all' ||
    domainGroups.value.length === 1
  ) {
    expandedGroupKeys.value = new Set(domainGroups.value.map((g) => g.key))
  } else {
    expandedGroupKeys.value = new Set()
  }
}

function isPrimaryDomainNode(domainFqn: string): boolean {
  if (!props.primaryDomainFqn) return false
  return domainFqn.toLowerCase() === props.primaryDomainFqn.toLowerCase()
}

function toggleExpandDomain(fqn: string): void {
  const next = new Set(expandedDomains.value)
  if (next.has(fqn)) next.delete(fqn)
  else next.add(fqn)
  expandedDomains.value = next
}

function expandAllDomains(nodes: CatalogDomainNode[]): void {
  const next = new Set(expandedDomains.value)
  const walk = (list: CatalogDomainNode[]) => {
    for (const n of list) {
      if (n.children.length > 0) {
        next.add(n.fullyQualifiedName)
        walk(n.children)
      }
    }
  }
  walk(nodes)
  expandedDomains.value = next
}

function toggleTable(fqn: string): void {
  const next = new Set(picked.value)
  if (next.has(fqn)) next.delete(fqn)
  else next.add(fqn)
  picked.value = next
}

function toggleDomainSelection(domainFqn: string): void {
  const list = tablesInDomain(domainFqn)
  if (list.length === 0) return
  const allSelected = list.every((t) => picked.value.has(t.fullyQualifiedName))
  const next = new Set(picked.value)
  for (const t of list) {
    if (allSelected) next.delete(t.fullyQualifiedName)
    else next.add(t.fullyQualifiedName)
  }
  picked.value = next
}

function toggleAllCatalogSelection(): void {
  if (catalogIndexTables.value.length === 0) return
  if (allCatalogState.value === 'all') {
    picked.value = new Set()
    return
  }
  const next = new Set(picked.value)
  for (const tbl of catalogIndexTables.value) {
    next.add(tbl.fullyQualifiedName)
  }
  picked.value = next
}

function toggleGroupSelection(group: DomainGroup): void {
  if (group.tables.length === 0) return
  const allSelected = group.tables.every((t) => picked.value.has(t.fullyQualifiedName))
  const next = new Set(picked.value)
  for (const tbl of group.tables) {
    if (allSelected) next.delete(tbl.fullyQualifiedName)
    else next.add(tbl.fullyQualifiedName)
  }
  picked.value = next
}

function selectGroupTables(group: DomainGroup, select: boolean): void {
  const next = new Set(picked.value)
  for (const tbl of group.tables) {
    if (select) next.add(tbl.fullyQualifiedName)
    else next.delete(tbl.fullyQualifiedName)
  }
  picked.value = next
}

function selectAllVisible(): void {
  const next = new Set(picked.value)
  for (const tbl of filteredTables.value) next.add(tbl.fullyQualifiedName)
  picked.value = next
}

function clearSelection(): void {
  picked.value = new Set()
}

async function runSearch(): Promise<void> {
  appliedQuery.value = query.value.trim()
  await omStore.searchTables({
    q: appliedQuery.value || undefined,
    domain: selectedDomainFqn.value || undefined,
    limit: 200,
  })
  syncDefaultExpandedGroups()
}

function clearSearch(): void {
  query.value = ''
  void runSearch()
}

function clearTreeFilters(): void {
  selectedDomainFqn.value = null
  void runSearch()
}

function pickDomain(domainFqn: string): void {
  selectedDomainFqn.value = domainFqn
  void runSearch()
}

function domainTypeBadgeClass(domainType: string): string {
  const norm = domainType.toLowerCase()
  if (norm.includes('aggregate')) return 'dtype--aggregate'
  if (norm.includes('consumer')) return 'dtype--consumer'
  return 'dtype--source'
}

function handleSave(): void {
  emit('save', Array.from(picked.value))
}

watch(assetTypeFilter, () => {
  syncDefaultExpandedGroups()
})

onMounted(async () => {
  await omStore.loadConfig()
  if (omStore.config?.configured) {
    catalogIndexLoading.value = true
    try {
      const [, fullList] = await Promise.all([
        omStore.loadCatalogTree(),
        studioApi.listCatalogTables({ limit: 200 }),
        runSearch(),
      ])
      allCatalogTables.value = fullList.items
      expandAllDomains(omStore.domains)
      syncDefaultExpandedGroups()
    } finally {
      catalogIndexLoading.value = false
    }
  }
})
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="picker-modal panel" role="dialog" aria-modal="true">
        <header class="picker-head">
          <div>
            <p class="eyebrow">
              {{
                mode === 'ai-draft'
                  ? 'Schema Inferring · OpenMetadata Domains'
                  : 'OpenMetadata Catalog Scope'
              }}
            </p>
            <h2>
              {{
                mode === 'ai-draft'
                  ? 'Select Domains & Datasets for Schema Inferring'
                  : 'Select Domains & Datasets'
              }}
            </h2>
            <p class="picker-sub">
              Check domains to include all their datasets, or expand any domain to fine-tune individual
              tables and views.
            </p>
          </div>
          <button type="button" class="close-btn" aria-label="Close modal" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <div v-if="!omStore.config?.configured" class="picker-empty-conn">
          <Database :size="24" />
          <p>Configure your OpenMetadata connection in the OpenMetadata tab first.</p>
        </div>

        <div v-else class="picker-split">
          <!-- Left Pane: Domain Hierarchy Tree with Tri-State Domain Selection -->
          <aside class="picker-tree" aria-label="OpenMetadata Domain Hierarchy">
            <div class="tree-tabs">
              <div class="tree-tab is-active">
                <Globe :size="13" />
                Domains
              </div>
              <span class="tree-tabs__hint">Check to select</span>
            </div>

            <div class="tree-scroll">
              <div
                class="tree-row tree-row--root"
                :class="{
                  'is-active': !selectedDomainFqn,
                  'is-selected-all': allCatalogState === 'all',
                  'is-selected-partial': allCatalogState === 'partial',
                }"
                @click="clearTreeFilters"
              >
                <input
                  type="checkbox"
                  class="tri-checkbox"
                  :checked="allCatalogState === 'all'"
                  :indeterminate.prop="allCatalogState === 'partial'"
                  :disabled="catalogIndexTables.length === 0"
                  aria-label="Select all catalog domains"
                  @click.stop
                  @change="toggleAllCatalogSelection"
                />
                <Layers :size="13" class="tree-icon" />
                <span class="tree-name">All Domains</span>
                <span
                  class="tree-count"
                  :class="{
                    'has-picked': allCatalogState === 'partial',
                    'is-all-picked': allCatalogState === 'all',
                  }"
                >
                  {{
                    allCatalogSelectedCount > 0
                      ? `${allCatalogSelectedCount}/${catalogIndexTables.length}`
                      : catalogIndexTables.length
                  }}
                </span>
              </div>

              <div v-if="omStore.treeLoading && omStore.domains.length === 0" class="tree-loading">
                <Loader2 :size="14" class="spin" />
                Loading domains…
              </div>

              <!-- Multi-level Domain Tree -->
              <template v-else>
                <div
                  v-for="row in visibleDomainRows"
                  :key="row.node.id"
                  class="domain-tree-item"
                  :style="{ '--depth': row.depth }"
                >
                  <div
                    class="tree-row"
                    :class="{
                      'is-active': selectedDomainFqn === row.node.fullyQualifiedName,
                      'is-parent': row.hasChildren,
                      'is-selected-all': domainStats(row.node.fullyQualifiedName).state === 'all',
                      'is-selected-partial':
                        domainStats(row.node.fullyQualifiedName).state === 'partial',
                    }"
                    :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
                    @click="pickDomain(row.node.fullyQualifiedName)"
                  >
                    <button
                      v-if="row.hasChildren"
                      type="button"
                      class="chevron-btn"
                      :aria-label="row.expanded ? 'Collapse domain' : 'Expand domain'"
                      @click.stop="toggleExpandDomain(row.node.fullyQualifiedName)"
                    >
                      <ChevronDown v-if="row.expanded" :size="13" />
                      <ChevronRight v-else :size="13" />
                    </button>
                    <span v-else class="chevron-spacer"></span>

                    <input
                      type="checkbox"
                      class="tri-checkbox"
                      :checked="domainStats(row.node.fullyQualifiedName).state === 'all'"
                      :indeterminate.prop="
                        domainStats(row.node.fullyQualifiedName).state === 'partial'
                      "
                      :disabled="domainStats(row.node.fullyQualifiedName).total === 0"
                      :aria-label="`Select domain ${row.node.name}`"
                      @click.stop
                      @change="toggleDomainSelection(row.node.fullyQualifiedName)"
                    />

                    <Globe
                      :size="13"
                      class="tree-icon"
                      :class="row.depth === 0 ? 'tree-icon--root' : 'tree-icon--sub'"
                    />

                    <div class="tree-label-col">
                      <span class="tree-name" :title="row.node.fullyQualifiedName">
                        {{ row.node.name }}
                      </span>
                      <div class="tree-badges">
                        <span
                          class="dtype-tag"
                          :class="domainTypeBadgeClass(row.node.domainType)"
                        >
                          {{ row.node.domainType }}
                        </span>
                        <span
                          v-if="isPrimaryDomainNode(row.node.fullyQualifiedName)"
                          class="primary-tag"
                        >
                          Primary
                        </span>
                      </div>
                    </div>

                    <span
                      class="tree-count"
                      :class="{
                        'has-picked': domainStats(row.node.fullyQualifiedName).state === 'partial',
                        'is-all-picked': domainStats(row.node.fullyQualifiedName).state === 'all',
                      }"
                      :title="`${domainStats(row.node.fullyQualifiedName).selected} of ${domainStats(row.node.fullyQualifiedName).total} datasets selected`"
                    >
                      {{
                        domainStats(row.node.fullyQualifiedName).selected > 0
                          ? `${domainStats(row.node.fullyQualifiedName).selected}/${domainStats(row.node.fullyQualifiedName).total}`
                          : domainStats(row.node.fullyQualifiedName).total
                      }}
                    </span>
                  </div>
                </div>
              </template>
            </div>
          </aside>

          <!-- Right Pane: Domain Context Banner + Search + Domain-Grouped Dataset Cards -->
          <section class="picker-main">
            <!-- Active Domain Breadcrumb & Hierarchy Context -->
            <div v-if="activeDomainMeta && activeDomainStats" class="domain-banner">
              <div class="domain-banner__info">
                <nav class="breadcrumb" aria-label="Domain hierarchy breadcrumb">
                  <button type="button" class="crumb-btn" @click="clearTreeFilters">
                    All Domains
                  </button>
                  <template v-for="(seg, idx) in activeDomainMeta.path" :key="seg.id">
                    <ChevronRight :size="12" class="crumb-sep" />
                    <button
                      type="button"
                      class="crumb-btn"
                      :class="{ 'is-current': idx === activeDomainMeta.path.length - 1 }"
                      @click="pickDomain(seg.fullyQualifiedName)"
                    >
                      {{ seg.name }}
                    </button>
                  </template>
                </nav>

                <div class="domain-banner__title-row">
                  <strong>{{ activeDomainMeta.node.name }}</strong>
                  <code class="domain-fqn">{{ activeDomainMeta.node.fullyQualifiedName }}</code>
                  <span
                    class="dtype-tag"
                    :class="domainTypeBadgeClass(activeDomainMeta.node.domainType)"
                  >
                    {{ activeDomainMeta.node.domainType }}
                  </span>
                  <span
                    v-if="isPrimaryDomainNode(activeDomainMeta.node.fullyQualifiedName)"
                    class="primary-tag"
                  >
                    Workspace Domain
                  </span>
                </div>
                <p v-if="activeDomainMeta.node.description" class="domain-banner__desc">
                  {{ activeDomainMeta.node.description }}
                </p>

                <!-- Quick sub-domain child pills if this is a parent domain -->
                <div v-if="activeDomainMeta.node.children.length > 0" class="subdomain-pills">
                  <span class="subdomain-label">Sub-domains:</span>
                  <button
                    v-for="child in activeDomainMeta.node.children"
                    :key="child.id"
                    type="button"
                    class="subdomain-pill"
                    :class="{
                      'is-all': domainStats(child.fullyQualifiedName).state === 'all',
                      'is-partial': domainStats(child.fullyQualifiedName).state === 'partial',
                    }"
                    @click="pickDomain(child.fullyQualifiedName)"
                  >
                    <Globe :size="10" />
                    {{ child.name }}
                    <span class="subdomain-pill__count">
                      {{
                        domainStats(child.fullyQualifiedName).selected > 0
                          ? `${domainStats(child.fullyQualifiedName).selected}/${domainStats(child.fullyQualifiedName).total}`
                          : domainStats(child.fullyQualifiedName).total
                      }}
                    </span>
                  </button>
                </div>
              </div>

              <div class="domain-banner__actions">
                <button
                  type="button"
                  class="domain-toggle-btn"
                  :class="{ 'is-all': activeDomainStats.state === 'all' }"
                  :disabled="activeDomainStats.total === 0"
                  @click="toggleDomainSelection(activeDomainMeta.node.fullyQualifiedName)"
                >
                  <Check v-if="activeDomainStats.state === 'all'" :size="13" />
                  {{
                    activeDomainStats.state === 'all'
                      ? `Deselect Domain (${activeDomainStats.total})`
                      : activeDomainStats.state === 'partial'
                        ? `Select All in Domain (${activeDomainStats.total})`
                        : `Select Entire Domain (${activeDomainStats.total})`
                  }}
                </button>
                <span v-if="activeDomainStats.state === 'partial'" class="domain-banner__partial-note">
                  {{ activeDomainStats.selected }} of {{ activeDomainStats.total }} selected
                </span>
              </div>
            </div>

            <!-- Search & Asset Type Toolbar -->
            <div class="picker-toolbar">
              <div class="search-wrap">
                <Search :size="14" />
                <input
                  v-model="query"
                  placeholder="Search domains or datasets by name, FQN, description, or tag…"
                  @keydown.enter.prevent="runSearch"
                />
                <button
                  v-if="query.length > 0"
                  type="button"
                  class="search-clear-btn"
                  aria-label="Clear search"
                  @click="clearSearch"
                >
                  <X :size="12" />
                </button>
              </div>

              <div class="type-filter" role="group" aria-label="Filter asset type">
                <button
                  type="button"
                  class="type-btn"
                  :class="{ 'is-active': assetTypeFilter === 'all' }"
                  @click="assetTypeFilter = 'all'"
                >
                  All
                </button>
                <button
                  type="button"
                  class="type-btn"
                  :class="{ 'is-active': assetTypeFilter === 'Table' }"
                  @click="assetTypeFilter = 'Table'"
                >
                  Tables
                </button>
                <button
                  type="button"
                  class="type-btn"
                  :class="{ 'is-active': assetTypeFilter === 'View' }"
                  @click="assetTypeFilter = 'View'"
                >
                  Views
                </button>
              </div>

              <button type="button" class="btn-secondary" @click="runSearch">Filter</button>
            </div>

            <div class="list-status-bar">
              <div class="list-status-bar__left">
                <span>{{ activeScopeLabel }}</span>
                <span class="scope-count-chip">
                  {{ domainGroups.length }} {{ domainGroups.length === 1 ? 'domain' : 'domains' }} ·
                  {{ filteredTables.length }} dataset(s)
                </span>
              </div>

              <button
                v-if="domainGroups.length > 0"
                type="button"
                class="expand-all-btn"
                @click="toggleExpandAllGroups"
              >
                <ChevronDown v-if="allGroupsExpanded" :size="13" />
                <ChevronRight v-else :size="13" />
                {{ allGroupsExpanded ? 'Collapse datasets' : 'Expand all datasets' }}
              </button>
            </div>

            <!-- Domain-Grouped Cards with Collapsible Fine-Grained Dataset Checklists -->
            <div class="picker-body">
              <div
                v-if="(omStore.tablesLoading || catalogIndexLoading) && omStore.tables.length === 0"
                class="picker-state"
              >
                <Loader2 :size="18" class="spin" />
                <p>Loading catalog domains & datasets…</p>
              </div>
              <div v-else-if="domainGroups.length === 0" class="picker-state">
                <p>No domains or datasets match the current filter.</p>
              </div>

              <div
                v-for="group in domainGroups"
                :key="group.key"
                class="domain-group"
                :class="{
                  'is-all': group.selectionState === 'all',
                  'is-partial': group.selectionState === 'partial',
                  'is-expanded': isGroupExpanded(group.key),
                }"
              >
                <div class="domain-group__head" @click="toggleGroupExpanded(group.key)">
                  <input
                    type="checkbox"
                    class="tri-checkbox tri-checkbox--lg"
                    :checked="group.selectionState === 'all'"
                    :indeterminate.prop="group.selectionState === 'partial'"
                    :aria-label="`Select all datasets in ${group.name}`"
                    @click.stop
                    @change="toggleGroupSelection(group)"
                  />

                  <div class="domain-group__identity">
                    <div class="domain-group__title-line">
                      <Globe :size="14" class="domain-group__icon" />
                      <span v-if="group.parentPath" class="domain-group__parent">
                        {{ group.parentPath }} ›
                      </span>
                      <strong class="domain-group__name">{{ group.name }}</strong>
                      <span
                        v-if="group.domainType"
                        class="dtype-tag"
                        :class="domainTypeBadgeClass(group.domainType)"
                      >
                        {{ group.domainType }}
                      </span>
                      <span v-if="group.isPrimary" class="primary-tag">Primary</span>
                    </div>
                    <p v-if="group.description" class="domain-group__desc">
                      {{ group.description }}
                    </p>
                  </div>

                  <div class="domain-group__right">
                    <span
                      class="domain-state-pill"
                      :class="`domain-state-pill--${group.selectionState}`"
                    >
                      <Check v-if="group.selectionState === 'all'" :size="11" />
                      <template v-if="group.selectionState === 'all'">
                        All {{ group.totalCount }} selected
                      </template>
                      <template v-else-if="group.selectionState === 'partial'">
                        Custom · {{ group.selectedCount }}/{{ group.totalCount }}
                      </template>
                      <template v-else>0/{{ group.totalCount }}</template>
                    </span>

                    <button
                      type="button"
                      class="domain-expand-btn"
                      :aria-expanded="isGroupExpanded(group.key)"
                      :aria-label="
                        isGroupExpanded(group.key)
                          ? `Collapse datasets in ${group.name}`
                          : `Expand datasets in ${group.name}`
                      "
                      @click.stop="toggleGroupExpanded(group.key)"
                    >
                      <ChevronDown v-if="isGroupExpanded(group.key)" :size="14" />
                      <ChevronRight v-else :size="14" />
                      <span>
                        {{ group.totalCount }} {{ group.totalCount === 1 ? 'dataset' : 'datasets' }}
                      </span>
                    </button>
                  </div>
                </div>

                <!-- Fine-Grained Dataset Selection Panel -->
                <div v-if="isGroupExpanded(group.key)" class="domain-group__datasets">
                  <div class="domain-group__subbar">
                    <span class="domain-group__subbar-hint">
                      <template v-if="group.isFilteredSubset">
                        Showing {{ group.totalCount }} matching dataset(s) of
                        {{ group.domainTotalCount }} in this domain
                      </template>
                      <template v-else>
                        Fine-grained selection — toggle individual datasets in {{ group.name }}
                      </template>
                    </span>
                    <div class="domain-group__subbar-actions">
                      <button
                        v-if="group.selectionState !== 'all'"
                        type="button"
                        class="link-action"
                        @click="selectGroupTables(group, true)"
                      >
                        Select all ({{ group.totalCount }})
                      </button>
                      <button
                        v-if="group.selectedCount > 0"
                        type="button"
                        class="link-action link-action--muted"
                        @click="selectGroupTables(group, false)"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div class="domain-group__list">
                    <label
                      v-for="tbl in group.tables"
                      :key="tbl.fullyQualifiedName"
                      class="table-opt"
                      :class="{ 'is-checked': picked.has(tbl.fullyQualifiedName) }"
                    >
                      <input
                        type="checkbox"
                        class="tri-checkbox"
                        :checked="picked.has(tbl.fullyQualifiedName)"
                        @change="toggleTable(tbl.fullyQualifiedName)"
                      />
                      <div class="table-opt__info">
                        <div class="table-opt__top">
                          <component
                            :is="tbl.tableType === 'View' ? Eye : Table2"
                            :size="13"
                            class="tbl-icon"
                          />
                          <strong>{{ tbl.name }}</strong>
                          <span class="pill">{{ tbl.tableType }}</span>
                          <span class="pill">{{ tbl.columnCount }} cols</span>
                          <span
                            v-for="tag in tbl.tags.slice(0, 2)"
                            :key="tag.tagFQN"
                            class="pill"
                            :class="tag.source === 'Glossary' ? 'pill--glossary' : 'pill--tag'"
                          >
                            {{ tag.tagFQN }}
                          </span>
                        </div>
                        <code>{{ tbl.fullyQualifiedName }}</code>
                        <p v-if="tbl.description" class="table-opt__desc">{{ tbl.description }}</p>
                      </div>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <footer class="picker-foot">
          <div class="picked-meta">
            <span class="picked-summary">
              <template v-if="selectedDomainSummary.total > 0">
                <strong>{{ selectedDomainSummary.total }}</strong>
                {{ selectedDomainSummary.total === 1 ? 'domain' : 'domains' }}
                <span v-if="selectedDomainSummary.partial > 0" class="domain-coverage">
                  ({{ selectedDomainSummary.full }} full, {{ selectedDomainSummary.partial }} custom)
                </span>
                <span class="summary-sep">·</span>
              </template>
              <strong>{{ picked.size }}</strong> dataset(s) selected
              <strong v-if="picked.size > 25" class="cluster-hint">
                (&gt;25 tables: Top-down refine will cluster automatically)
              </strong>
            </span>
            <div v-if="filteredTables.length > 0" class="quick-select-actions">
              <button type="button" class="link-action" @click="selectAllVisible">
                Select visible
              </button>
              <button
                v-if="picked.size > 0"
                type="button"
                class="link-action"
                @click="clearSelection"
              >
                Clear all
              </button>
            </div>
          </div>
          <div class="foot-actions">
            <button type="button" class="btn-secondary" @click="emit('close')">Cancel</button>
            <button
              type="button"
              class="btn-primary"
              :disabled="saving || (mode === 'ai-draft' && picked.size === 0)"
              @click="handleSave"
            >
              <Sparkles v-if="mode === 'ai-draft'" :size="14" />
              <Check v-else :size="14" />
              {{
                mode === 'ai-draft'
                  ? `Start Schema Inferring (${picked.size})`
                  : `Save Scope (${picked.size})`
              }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(4px);
}

.picker-modal {
  width: min(1040px, 95vw);
  height: min(84vh, 740px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.picker-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.picker-head h2 {
  font-size: 16px;
  font-weight: 700;
}

.picker-sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-muted);
}

.close-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
}

.close-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.picker-empty-conn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-muted);
  padding: 36px;
}

.picker-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
}

/* Shared Tri-State Checkbox */
.tri-checkbox {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
  flex-shrink: 0;
}

.tri-checkbox--lg {
  width: 16px;
  height: 16px;
  margin-top: 2px;
}

.tri-checkbox:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Left Domain & Hierarchy Tree */
.picker-tree {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--border);
  background: #f9fafd;
}

.tree-tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
}

.tree-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 650;
}

.tree-tab.is-active {
  background: #fff;
  border-color: var(--border-strong);
  color: var(--accent-strong);
  box-shadow: var(--shadow-xs);
}

.tree-tabs__hint {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-subtle);
}

.tree-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tree-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 16px 10px;
  font-size: 12px;
  color: var(--text-muted);
}

.domain-tree-item {
  position: relative;
}

.tree-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.tree-row:hover {
  background: #eef2ff70;
  color: var(--text);
}

.tree-row.is-selected-all:not(.is-active) {
  background: rgba(236, 253, 245, 0.55);
}

.tree-row.is-active {
  background: var(--accent-soft);
  border-color: #c7d2fe;
  color: var(--accent-strong);
}

.tree-row--root {
  margin-bottom: 4px;
  font-weight: 650;
}

.chevron-btn {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  flex-shrink: 0;
}

.chevron-btn:hover {
  background: rgba(15, 23, 42, 0.08);
  color: var(--text);
}

.chevron-spacer {
  width: 16px;
  flex-shrink: 0;
}

.tree-icon {
  flex-shrink: 0;
  color: var(--text-muted);
}

.tree-icon--root {
  color: #4f46e5;
}

.tree-icon--sub {
  color: #0891b2;
}

.tree-label-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  line-height: 1.25;
}

.tree-badges {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.dtype-tag {
  display: inline-flex;
  align-self: flex-start;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.01em;
}

.dtype--aggregate {
  background: #ede9fe;
  color: #5b21b6;
}

.dtype--consumer {
  background: #e0f2fe;
  color: #0369a1;
}

.dtype--source {
  background: #fef3c7;
  color: #92400e;
}

.primary-tag {
  display: inline-flex;
  padding: 0 5px;
  border-radius: 4px;
  background: #e0e7ff;
  color: #3730a3;
  font-size: 9.5px;
  font-weight: 700;
}

.tree-count {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.tree-count.has-picked {
  background: #dbeafe;
  color: #1d4ed8;
}

.tree-count.is-all-picked {
  background: #d1fae5;
  color: #047857;
}

/* Right Main Pane */
.picker-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.domain-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background: linear-gradient(180deg, #f5f7ff 0%, #ffffff 100%);
  flex-shrink: 0;
}

.domain-banner__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px;
  font-size: 11px;
}

.crumb-btn {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.crumb-btn:hover {
  color: var(--accent-strong);
  text-decoration: underline;
}

.crumb-btn.is-current {
  color: var(--accent-strong);
  font-weight: 700;
}

.crumb-sep {
  color: var(--text-subtle);
}

.domain-banner__title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 13.5px;
}

.domain-fqn {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
}

.domain-banner__desc {
  font-size: 11.5px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.subdomain-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.subdomain-label {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--text-muted);
}

.subdomain-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid #c7d2fe;
  border-radius: var(--radius-pill);
  background: #ffffff;
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.subdomain-pill:hover {
  background: var(--accent-soft);
}

.subdomain-pill.is-all {
  border-color: #a7f3d0;
  background: #ecfdf5;
  color: #047857;
}

.subdomain-pill.is-partial {
  border-color: #bfdbfe;
  background: #eff6ff;
  color: #1d4ed8;
}

.subdomain-pill__count {
  font-size: 10px;
  font-weight: 700;
  opacity: 0.85;
}

.domain-banner__actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex-shrink: 0;
}

.domain-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid #c7d2fe;
  border-radius: 8px;
  background: #ffffff;
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.domain-toggle-btn:hover:not(:disabled) {
  background: var(--accent-soft);
}

.domain-toggle-btn.is-all {
  border-color: #a7f3d0;
  background: #ecfdf5;
  color: #047857;
}

.domain-banner__partial-note {
  font-size: 10.5px;
  font-weight: 600;
  color: #1d4ed8;
}

.picker-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  flex-shrink: 0;
}

.search-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: #fff;
}

.search-wrap input {
  flex: 1;
  height: 32px;
  border: none;
  outline: none;
  font-size: 12.5px;
}

.search-clear-btn {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 999px;
  background: var(--surface-muted);
  color: var(--text-muted);
}

.search-clear-btn:hover {
  background: var(--border-strong);
  color: var(--text);
}

.type-filter {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: #fff;
}

.type-btn {
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 600;
}

.type-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.btn-secondary {
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: #fff;
  font-size: 12.5px;
  font-weight: 600;
}

.list-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
  flex-shrink: 0;
}

.list-status-bar__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.scope-count-chip {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10.5px;
}

.expand-all-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #fff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.expand-all-btn:hover {
  border-color: #c7d2fe;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.picker-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.picker-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 36px;
  color: var(--text-muted);
}

/* Domain-First Collapsible Cards */
.domain-group {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.domain-group:hover {
  border-color: #c7d2fe;
}

.domain-group.is-all {
  border-color: #86efac;
  box-shadow: 0 1px 3px rgba(5, 150, 105, 0.06);
}

.domain-group.is-partial {
  border-color: #a5b4fc;
  box-shadow: 0 1px 3px rgba(79, 70, 229, 0.07);
}

.domain-group__head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 13px;
  cursor: pointer;
  background: #fff;
  transition: background 0.14s ease;
}

.domain-group.is-all > .domain-group__head {
  background: linear-gradient(90deg, rgba(236, 253, 245, 0.72) 0%, #ffffff 70%);
}

.domain-group.is-partial > .domain-group__head {
  background: linear-gradient(90deg, rgba(238, 242, 255, 0.78) 0%, #ffffff 70%);
}

.domain-group__head:hover {
  background: #f8faff;
}

.domain-group__identity {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.domain-group__title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.domain-group__icon {
  color: var(--accent);
  flex-shrink: 0;
}

.domain-group.is-all .domain-group__icon {
  color: var(--success);
}

.domain-group__parent {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.domain-group__name {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text);
}

.domain-group__desc {
  font-size: 11.5px;
  color: var(--text-secondary);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.domain-group__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.domain-state-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.domain-state-pill--all {
  background: #d1fae5;
  color: #047857;
}

.domain-state-pill--partial {
  background: #dbeafe;
  color: #1d4ed8;
}

.domain-state-pill--none {
  background: var(--surface-muted);
  color: var(--text-muted);
}

.domain-expand-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: #fff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.domain-expand-btn:hover {
  border-color: #c7d2fe;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.domain-group__datasets {
  border-top: 1px solid var(--border);
  background: #fafbfe;
  padding: 8px 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.domain-group__subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px 2px;
}

.domain-group__subbar-hint {
  font-size: 11px;
  color: var(--text-muted);
}

.domain-group__subbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.domain-group__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.table-opt {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  cursor: pointer;
  background: #fff;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.table-opt:hover {
  border-color: #c7d2fe;
}

.table-opt.is-checked {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.table-opt__info {
  flex: 1;
  min-width: 0;
}

.table-opt__top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tbl-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.table-opt__info code {
  display: block;
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
}

.table-opt__desc {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--text-secondary);
}

.pill {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-secondary);
}

.pill--glossary {
  background: #ecfeff;
  color: #0e7490;
}

.pill--tag {
  background: #f1f5f9;
  color: #475569;
}

.picker-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-top: 1px solid var(--border);
  background: var(--surface-soft);
  flex-shrink: 0;
}

.picked-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.picked-summary {
  font-size: 12.5px;
  color: var(--text-secondary);
}

.domain-coverage {
  margin-left: 4px;
  color: var(--text-muted);
  font-size: 12px;
}

.summary-sep {
  margin: 0 6px;
  color: var(--text-subtle);
}

.quick-select-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.link-action {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
}

.link-action--muted {
  color: var(--text-muted);
}

.link-action:hover {
  text-decoration: underline;
}

.cluster-hint {
  margin-left: 6px;
  color: var(--accent-strong);
}

.foot-actions {
  display: flex;
  gap: 8px;
}

@media (max-width: 760px) {
  .picker-split {
    grid-template-columns: 1fr;
  }

  .picker-tree {
    max-height: 220px;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}
</style>
