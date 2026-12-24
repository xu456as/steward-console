<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  GitBranch,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Plug,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Tag,
} from 'lucide-vue-next'
import { useOpenMetadataStore } from '@/stores/openmetadata'
import type { CatalogDomainNode } from '@shared'

const omStore = useOpenMetadataStore()

const baseUrlInput = ref('')
const botTokenInput = ref('')
const showConfigForm = ref(true)

const searchQuery = ref('')
const selectedDomainFqn = ref<string | null>(null)

const saveFeedback = ref<string | null>(null)

const selectedDetail = computed(() =>
  omStore.selectedTableFqn ? (omStore.tableDetailCache[omStore.selectedTableFqn] ?? null) : null,
)

const flattenedDomains = computed(() => {
  const result: Array<{ node: CatalogDomainNode; depth: number }> = []
  const walk = (nodes: CatalogDomainNode[], depth: number) => {
    for (const node of nodes) {
      result.push({ node, depth })
      if (node.children.length > 0) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(omStore.domains, 0)
  return result
})

const activeFilterLabel = computed(() => {
  if (selectedDomainFqn.value) return `Domain: ${selectedDomainFqn.value}`
  return 'All Catalog Assets'
})

function buildSearchParams(after?: string) {
  return {
    q: searchQuery.value.trim() || undefined,
    domain: selectedDomainFqn.value || undefined,
    limit: 50,
    after,
  }
}

async function refreshCatalog(): Promise<void> {
  if (!omStore.config?.configured) return
  await Promise.all([omStore.loadCatalogTree(), omStore.searchTables(buildSearchParams())])
}

async function handleSaveConfig(): Promise<void> {
  saveFeedback.value = null
  try {
    await omStore.saveConfig({
      baseUrl: baseUrlInput.value,
      botToken: botTokenInput.value.trim() || undefined,
    })
    botTokenInput.value = ''
    saveFeedback.value = 'Connection settings saved securely on backend.'
    await refreshCatalog()
  } catch {
    // Error captured in store.configError
  }
}

async function handleTestAndBootstrap(): Promise<void> {
  saveFeedback.value = null
  try {
    if (baseUrlInput.value.trim()) {
      await omStore.saveConfig({
        baseUrl: baseUrlInput.value,
        botToken: botTokenInput.value.trim() || undefined,
      })
      botTokenInput.value = ''
    }
    const res = await omStore.testConnection()
    if (res.ok) {
      await refreshCatalog()
    }
  } catch {
    // Error captured in store.configError
  }
}

function clearTreeFilters(): void {
  selectedDomainFqn.value = null
  void omStore.searchTables(buildSearchParams())
}

function pickDomain(domainFqn: string): void {
  selectedDomainFqn.value = selectedDomainFqn.value === domainFqn ? null : domainFqn
  void omStore.searchTables(buildSearchParams())
}

function handleSearchSubmit(): void {
  void omStore.searchTables(buildSearchParams())
}

function handleLoadMore(): void {
  if (!omStore.nextCursor || omStore.tablesLoading) return
  void omStore.searchTables(buildSearchParams(omStore.nextCursor), true)
}

watch(
  () => omStore.config,
  (cfg) => {
    if (cfg && !baseUrlInput.value && cfg.baseUrl) {
      baseUrlInput.value = cfg.baseUrl
    }
  },
  { immediate: true },
)

onMounted(async () => {
  await omStore.loadConfig()
  if (omStore.config?.configured) {
    baseUrlInput.value = omStore.config.baseUrl
    await refreshCatalog()
  }
})
</script>

<template>
  <section class="om-view">
    <header class="om-head">
      <div class="om-head__title">
        <span class="om-head__icon" aria-hidden="true">
          <Plug :size="20" />
        </span>
        <div>
          <p class="eyebrow">OpenMetadata Integration</p>
          <h1>Connection Center &amp; Catalog Explorer</h1>
          <p class="om-head__sub">
            Connect to corporate OpenMetadata, bootstrap Studio Custom Properties, and inspect live
            tables, schemas, lineage, tags, and PII-masked enum samples.
          </p>
        </div>
      </div>

      <div class="om-head__actions">
        <button
          type="button"
          class="btn-secondary"
          @click="showConfigForm = !showConfigForm"
        >
          <KeyRound :size="14" />
          {{ showConfigForm ? 'Hide Connection' : 'Connection Settings' }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          :disabled="!omStore.config?.configured || omStore.treeLoading || omStore.tablesLoading"
          @click="refreshCatalog"
        >
          <RefreshCw :size="14" :class="{ spin: omStore.treeLoading || omStore.tablesLoading }" />
          Refresh Catalog
        </button>
      </div>
    </header>

    <!-- Connection Center Panel -->
    <section v-if="showConfigForm" class="panel conn-panel" aria-label="OpenMetadata Connection">
      <div class="conn-grid">
        <label class="field">
          <span class="field__label">OpenMetadata Server URL</span>
          <input
            v-model="baseUrlInput"
            type="url"
            class="field__input"
            placeholder="https://openmetadata.company.com"
            autocomplete="off"
          />
        </label>

        <label class="field">
          <span class="field__label">
            Bot JWT Credential
            <span v-if="omStore.config?.hasToken" class="token-badge">
              Saved ({{ omStore.config.maskedToken }})
            </span>
          </span>
          <input
            v-model="botTokenInput"
            type="password"
            class="field__input"
            :placeholder="
              omStore.config?.hasToken
                ? 'Leave blank to keep stored Bot JWT, or paste new token'
                : 'Paste OpenMetadata Ingestion/Admin Bot JWT'
            "
            autocomplete="new-password"
          />
        </label>

        <div class="conn-actions">
          <button
            type="button"
            class="btn-secondary"
            :disabled="omStore.configSaving || !baseUrlInput.trim()"
            @click="handleSaveConfig"
          >
            <Loader2 v-if="omStore.configSaving" :size="14" class="spin" />
            <Save v-else :size="14" />
            Save
          </button>
          <button
            type="button"
            class="btn-primary conn-test-btn"
            :disabled="omStore.testing || !baseUrlInput.trim()"
            @click="handleTestAndBootstrap"
          >
            <Loader2 v-if="omStore.testing" :size="14" class="spin" />
            <ShieldCheck v-else :size="15" />
            Test &amp; Bootstrap Properties
          </button>
        </div>
      </div>

      <p v-if="omStore.configError" class="banner banner--error" role="alert">
        <AlertCircle :size="15" />
        <span>{{ omStore.configError }}</span>
      </p>

      <p v-else-if="saveFeedback" class="banner banner--info" role="status">
        <CheckCircle2 :size="15" />
        <span>{{ saveFeedback }}</span>
      </p>

      <div
        v-if="omStore.testResult"
        class="test-result"
        :class="omStore.testResult.ok ? 'test-result--ok' : 'test-result--warn'"
      >
        <div class="test-result__summary">
          <component :is="omStore.testResult.ok ? CheckCircle2 : AlertCircle" :size="16" />
          <strong>{{ omStore.testResult.message }}</strong>
          <span class="perm-pill" :class="{ 'is-ok': omStore.testResult.readAccess }">
            Read: {{ omStore.testResult.readAccess ? 'OK' : 'Failed' }}
          </span>
          <span class="perm-pill" :class="{ 'is-ok': omStore.testResult.writeAccess }">
            Write / Custom Props: {{ omStore.testResult.writeAccess ? 'OK' : 'Restricted' }}
          </span>
        </div>

        <div
          v-if="omStore.testResult.customProperties.length > 0"
          class="bootstrap-list"
          aria-label="Bootstrapped custom properties"
        >
          <span
            v-for="prop in omStore.testResult.customProperties"
            :key="`${prop.entityType}.${prop.propertyName}`"
            class="prop-pill"
            :class="`prop-pill--${prop.status}`"
            :title="prop.message || `${prop.entityType}.${prop.propertyName} (${prop.status})`"
          >
            <code>{{ prop.entityType }}.{{ prop.propertyName }}</code>
            <span>{{ prop.status }}</span>
          </span>
        </div>
      </div>
    </section>

    <!-- 3-Pane Live Catalog Explorer -->
    <div v-if="!omStore.config?.configured" class="panel empty-state">
      <Plug :size="28" class="empty-state__icon" />
      <h2>Connect OpenMetadata to Explore Your Catalog</h2>
      <p>
        Enter your corporate OpenMetadata server URL and Bot JWT above to browse Domains, Tables,
        Lineage, and PII-safe sample values.
      </p>
    </div>

    <div v-else class="explorer-grid">
      <!-- Left: Domain Tree -->
      <aside class="panel explorer-tree" aria-label="OpenMetadata domains">
        <div class="tree-tabs">
          <div class="tree-tab is-active">
            <Globe :size="13" />
            Domains
          </div>
        </div>

        <div class="tree-body">
          <button
            type="button"
            class="tree-item"
            :class="{ 'is-active': !selectedDomainFqn }"
            @click="clearTreeFilters"
          >
            <Layers :size="13" />
            <span>All Assets</span>
          </button>

          <div v-if="omStore.treeLoading" class="pane-loading">
            <Loader2 :size="15" class="spin" />
            Loading domains…
          </div>
          <div v-else-if="omStore.treeError" class="pane-error">
            <AlertCircle :size="15" />
            <span>{{ omStore.treeError }}</span>
          </div>

          <template v-else>
            <button
              v-for="entry in flattenedDomains"
              :key="entry.node.id"
              type="button"
              class="tree-item"
              :class="{ 'is-active': selectedDomainFqn === entry.node.fullyQualifiedName }"
              :style="{ paddingLeft: `${10 + entry.depth * 14}px` }"
              @click="pickDomain(entry.node.fullyQualifiedName)"
            >
              <Globe :size="13" />
              <span class="tree-item__name">{{ entry.node.name }}</span>
            </button>
            <p v-if="flattenedDomains.length === 0" class="pane-empty">No domains returned.</p>
          </template>
        </div>
      </aside>

      <!-- Center: Table & View List -->
      <section class="panel explorer-list" aria-label="Catalog tables and views">
        <form class="list-toolbar" @submit.prevent="handleSearchSubmit">
          <div class="search-input-wrap">
            <Search :size="14" />
            <input
              v-model="searchQuery"
              type="search"
              placeholder="Filter tables, views, descriptions, or tags…"
              aria-label="Filter catalog assets"
            />
          </div>
          <button type="submit" class="btn-secondary btn-sm">Search</button>
        </form>

        <div class="list-meta">
          <span class="list-meta__scope">{{ activeFilterLabel }}</span>
          <span class="chip">{{ omStore.tablesTotal }} assets</span>
        </div>

        <div class="list-body">
          <div v-if="omStore.tablesLoading && omStore.tables.length === 0" class="pane-loading">
            <Loader2 :size="15" class="spin" />
            Loading tables &amp; views…
          </div>
          <div v-else-if="omStore.tablesError" class="pane-error">
            <AlertCircle :size="15" />
            <span>{{ omStore.tablesError }}</span>
          </div>
          <div v-else-if="omStore.tables.length === 0" class="pane-empty">
            No matching tables or views in this scope.
          </div>

          <button
            v-for="table in omStore.tables"
            :key="table.fullyQualifiedName"
            type="button"
            class="asset-row"
            :class="{ 'is-selected': omStore.selectedTableFqn === table.fullyQualifiedName }"
            @click="omStore.selectTable(table.fullyQualifiedName)"
          >
            <div class="asset-row__top">
              <span class="asset-row__name">
                <component :is="table.tableType === 'View' ? Eye : Table2" :size="14" />
                {{ table.name }}
              </span>
              <span class="asset-type-badge">{{ table.tableType }}</span>
            </div>
            <code class="asset-row__fqn">{{ table.fullyQualifiedName }}</code>
            <p v-if="table.description" class="asset-row__desc">{{ table.description }}</p>
            <div class="asset-row__tags">
              <span v-if="table.domainName" class="mini-tag mini-tag--domain">
                {{ table.domainName }}
              </span>
              <span class="mini-tag">{{ table.columnCount }} cols</span>
              <span
                v-for="tag in table.tags.slice(0, 3)"
                :key="tag.tagFQN"
                class="mini-tag"
                :class="tag.source === 'Glossary' ? 'mini-tag--glossary' : 'mini-tag--class'"
              >
                {{ tag.tagFQN }}
              </span>
            </div>
          </button>

          <button
            v-if="omStore.nextCursor"
            type="button"
            class="load-more-btn"
            :disabled="omStore.tablesLoading"
            @click="handleLoadMore"
          >
            <Loader2 v-if="omStore.tablesLoading" :size="13" class="spin" />
            Load more assets
          </button>
        </div>
      </section>

      <!-- Right: Table Detail Inspector -->
      <section class="panel explorer-detail" aria-label="Asset schema and lineage inspector">
        <div v-if="omStore.detailLoading && !selectedDetail" class="pane-loading">
          <Loader2 :size="16" class="spin" />
          Loading schema, lineage, and PII-safe samples…
        </div>
        <div v-else-if="omStore.detailError && !selectedDetail" class="pane-error">
          <AlertCircle :size="16" />
          <span>{{ omStore.detailError }}</span>
        </div>
        <div v-else-if="!selectedDetail" class="pane-empty pane-empty--center">
          <Table2 :size="24" />
          <p>Select a Table or View to inspect columns, PK/FK keys, lineage, tags, and samples.</p>
        </div>

        <div v-else class="detail-scroll">
          <header class="detail-head">
            <div>
              <div class="detail-head__title-row">
                <h2>{{ selectedDetail.name }}</h2>
                <span class="asset-type-badge">{{ selectedDetail.tableType }}</span>
                <span v-if="selectedDetail.domainName" class="mini-tag mini-tag--domain">
                  {{ selectedDetail.domainName }}
                </span>
              </div>
              <code class="detail-fqn">{{ selectedDetail.fullyQualifiedName }}</code>
              <p v-if="selectedDetail.description" class="detail-desc">
                {{ selectedDetail.description }}
              </p>
            </div>
            <div v-if="selectedDetail.piiMaskedColumnCount > 0" class="pii-notice">
              <ShieldAlert :size="14" />
              {{ selectedDetail.piiMaskedColumnCount }} PII column(s) masked
            </div>
          </header>

          <!-- Governance Tags & Glossary Terms -->
          <div v-if="selectedDetail.tags.length > 0" class="detail-section">
            <h3 class="detail-section__title">
              <Tag :size="13" />
              Governance Tags &amp; Glossary Terms
            </h3>
            <div class="tag-strip">
              <span
                v-for="tag in selectedDetail.tags"
                :key="tag.tagFQN"
                class="mini-tag"
                :class="tag.source === 'Glossary' ? 'mini-tag--glossary' : 'mini-tag--class'"
              >
                {{ tag.source }}: {{ tag.tagFQN }}
              </span>
            </div>
          </div>

          <!-- Columns Table -->
          <div class="detail-section">
            <h3 class="detail-section__title">
              <Table2 :size="13" />
              Columns ({{ selectedDetail.columns.length }})
            </h3>
            <div class="col-table-wrap">
              <table class="col-table">
                <thead>
                  <tr>
                    <th>Column</th>
                    <th>Type</th>
                    <th>Constraints &amp; Tags</th>
                    <th>Enum Samples (PII-Safe)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="col in selectedDetail.columns" :key="col.name">
                    <td>
                      <div class="col-name">{{ col.name }}</div>
                      <div v-if="col.description" class="col-desc">{{ col.description }}</div>
                    </td>
                    <td>
                      <code class="col-type">{{ col.dataTypeDisplay || col.dataType }}</code>
                    </td>
                    <td>
                      <div class="col-badges">
                        <span v-if="col.isPrimaryKey" class="key-badge key-badge--pk">PK</span>
                        <span
                          v-if="col.isForeignKey"
                          class="key-badge key-badge--fk"
                          :title="col.foreignKeyTarget ? `FK -> ${col.foreignKeyTarget}` : 'Foreign Key'"
                        >
                          <Link2 :size="10" />
                          FK
                        </span>
                        <span
                          v-for="tag in col.tags"
                          :key="tag.tagFQN"
                          class="mini-tag"
                          :class="
                            col.isPiiSensitive
                              ? 'mini-tag--pii'
                              : tag.source === 'Glossary'
                                ? 'mini-tag--glossary'
                                : 'mini-tag--class'
                          "
                        >
                          {{ tag.tagFQN }}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span
                        v-if="col.isPiiSensitive"
                        class="pii-masked-pill"
                        :title="col.piiRedactedReason || 'Masked due to PII classification'"
                      >
                        <ShieldAlert :size="11" />
                        PII Masked
                      </span>
                      <div v-else-if="col.sampleValues.length > 0" class="sample-chips">
                        <code v-for="val in col.sampleValues.slice(0, 6)" :key="val">
                          {{ val }}
                        </code>
                      </div>
                      <span v-else class="col-muted">
                        {{
                          col.distinctCount && col.distinctCount > 25
                            ? `High cardinality (${col.distinctCount})`
                            : '—'
                        }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Lineage Summary -->
          <div class="detail-section">
            <h3 class="detail-section__title">
              <GitBranch :size="13" />
              Lineage Summary
            </h3>
            <div class="lineage-grid">
              <div class="lineage-box">
                <p class="lineage-box__head">
                  <ArrowUpRight :size="13" />
                  Upstream ({{ selectedDetail.upstreamLineage.length }})
                </p>
                <p v-if="selectedDetail.upstreamLineage.length === 0" class="col-muted">
                  No upstream edges recorded.
                </p>
                <div
                  v-for="edge in selectedDetail.upstreamLineage"
                  :key="`${edge.fromEntityFqn}->${edge.toEntityFqn}`"
                  class="lineage-item"
                >
                  <code>{{ edge.fromEntityFqn }}</code>
                  <pre v-if="edge.sqlQuery" class="lineage-sql">{{ edge.sqlQuery }}</pre>
                </div>
              </div>

              <div class="lineage-box">
                <p class="lineage-box__head">
                  <ArrowDownRight :size="13" />
                  Downstream ({{ selectedDetail.downstreamLineage.length }})
                </p>
                <p v-if="selectedDetail.downstreamLineage.length === 0" class="col-muted">
                  No downstream edges recorded.
                </p>
                <div
                  v-for="edge in selectedDetail.downstreamLineage"
                  :key="`${edge.fromEntityFqn}->${edge.toEntityFqn}`"
                  class="lineage-item"
                >
                  <code>{{ edge.toEntityFqn }}</code>
                  <pre v-if="edge.sqlQuery" class="lineage-sql">{{ edge.sqlQuery }}</pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.om-view {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

.om-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.om-head__title {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.om-head__icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(135deg, #0891b2 0%, #4f46e5 100%);
  color: #fff;
  flex-shrink: 0;
}

.om-head h1 {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.om-head__sub {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.om-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 600;
}

.btn-secondary:hover:not(:disabled) {
  background: var(--surface-soft);
  color: var(--text);
}

.btn-sm {
  height: 32px;
  padding: 0 10px;
}

.conn-panel {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex-shrink: 0;
}

.conn-grid {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) minmax(240px, 1fr) auto;
  gap: 12px;
  align-items: end;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field__label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--text-secondary);
}

.token-badge {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--success-soft);
  color: var(--success);
  font-size: 10.5px;
  font-weight: 650;
}

.field__input {
  height: 36px;
  padding: 0 11px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--surface);
  font-size: 13px;
}

.field__input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.conn-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.conn-test-btn {
  height: 36px;
  font-size: 12.5px;
  padding: 0 14px;
}

.banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 550;
}

.banner--error {
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid #fecaca;
}

.banner--info {
  background: var(--accent-soft);
  color: var(--accent-strong);
  border: 1px solid #c7d2fe;
}

.test-result {
  padding: 10px 12px;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.test-result--ok {
  background: var(--success-soft);
  border: 1px solid #a7f3d0;
  color: #065f46;
}

.test-result--warn {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
}

.test-result__summary {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.perm-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: rgba(15, 23, 42, 0.08);
  font-size: 11px;
  font-weight: 650;
}

.perm-pill.is-ok {
  background: rgba(5, 150, 105, 0.16);
  color: #047857;
}

.bootstrap-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.prop-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(15, 23, 42, 0.12);
}

.prop-pill--created {
  border-color: #6ee7b7;
  color: #047857;
}

.prop-pill--existing {
  border-color: #cbd5e1;
  color: #475569;
}

.prop-pill--failed {
  border-color: #fca5a5;
  color: #b91c1c;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 32px;
  color: var(--text-muted);
}

.empty-state__icon {
  color: var(--accent);
}

.empty-state h2 {
  font-size: 16px;
  color: var(--text);
}

.explorer-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 240px minmax(280px, 340px) minmax(0, 1fr);
  gap: 12px;
}

.explorer-tree,
.explorer-list,
.explorer-detail {
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tree-tabs {
  display: flex;
  align-items: center;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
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
  font-weight: 600;
}

.tree-tab.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
  border-color: #c7d2fe;
}

.tree-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tree-item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 550;
  text-align: left;
}

.tree-item:hover {
  background: var(--surface-muted);
}

.tree-item.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 650;
}

.tree-item__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-item__meta {
  font-size: 10px;
  color: var(--text-subtle);
}

.list-toolbar {
  display: flex;
  gap: 6px;
  padding: 10px;
  border-bottom: 1px solid var(--border);
}

.search-input-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-subtle);
}

.search-input-wrap input {
  flex: 1;
  border: none;
  outline: none;
  height: 30px;
  font-size: 12.5px;
  color: var(--text);
}

.list-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--text-muted);
}

.list-meta__scope {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.list-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.asset-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  text-align: left;
  transition:
    border-color 0.14s ease,
    background 0.14s ease;
}

.asset-row:hover {
  border-color: #c7d2fe;
  background: #fafbff;
}

.asset-row.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.asset-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.asset-row__name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.asset-type-badge {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 650;
}

.asset-row__fqn,
.detail-fqn {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  word-break: break-all;
}

.asset-row__desc {
  font-size: 12px;
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.asset-row__tags,
.tag-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mini-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.mini-tag--domain {
  background: #eef2ff;
  color: #4338ca;
}

.mini-tag--glossary {
  background: #ecfeff;
  color: #0e7490;
}

.mini-tag--class {
  background: #f1f5f9;
  color: #475569;
}

.mini-tag--pii {
  background: #fef2f2;
  color: #b91c1c;
  border: 1px solid #fecaca;
}

.load-more-btn {
  margin-top: 4px;
  height: 32px;
  border: 1px dashed var(--border-strong);
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 600;
}

.detail-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}

.detail-head__title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.detail-head h2 {
  font-size: 17px;
  font-weight: 700;
}

.detail-desc {
  margin-top: 6px;
  font-size: 12.5px;
  color: var(--text-secondary);
}

.pii-notice {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.detail-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-section__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.col-table-wrap {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow-x: auto;
}

.col-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.col-table th {
  padding: 8px 10px;
  text-align: left;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

.col-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}

.col-table tbody tr:last-child td {
  border-bottom: none;
}

.col-name {
  font-weight: 650;
  color: var(--text);
}

.col-desc {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.col-type {
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
}

.col-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.key-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 700;
}

.key-badge--pk {
  background: #fef3c7;
  color: #b45309;
}

.key-badge--fk {
  background: #e0f2fe;
  color: #0369a1;
}

.pii-masked-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: #fef2f2;
  color: #b91c1c;
  border: 1px solid #fecaca;
  font-size: 11px;
  font-weight: 650;
}

.sample-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.sample-chips code {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 11px;
}

.col-muted {
  color: var(--text-subtle);
  font-size: 11.5px;
}

.lineage-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.lineage-box {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lineage-box__head {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 650;
  color: var(--text);
}

.lineage-item code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--accent-strong);
  word-break: break-all;
}

.lineage-sql {
  margin: 4px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: #0f172a;
  color: #e2e8f0;
  font-family: var(--font-mono);
  font-size: 10.5px;
  overflow-x: auto;
  white-space: pre-wrap;
}

.pane-loading,
.pane-error,
.pane-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 12px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.pane-error {
  color: var(--danger);
}

.pane-empty--center {
  flex: 1;
  flex-direction: column;
  justify-content: center;
  text-align: center;
}

@media (max-width: 1200px) {
  .conn-grid {
    grid-template-columns: 1fr;
  }

  .explorer-grid {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }
}
</style>
