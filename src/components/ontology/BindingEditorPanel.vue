<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-vue-next'
import type {
  BusinessFilterSpec,
  CatalogTableDetail,
  ExtensionTableJoin,
  LinkTypeSpec,
  MetricSpec,
  ObjectTypeSpec,
  OntologyDraft,
  PropertySpec,
  SchemaDriftReport,
} from '@shared'

const props = withDefaults(
  defineProps<{
    selectedTables: string[]
    draft: OntologyDraft
    driftReport: SchemaDriftReport | null
    driftLoading: boolean
    saving?: boolean
    embedded?: boolean
    selectedObjectId?: string | null
    selectedLinkId?: string | null
  }>(),
  {
    saving: false,
    embedded: false,
    selectedObjectId: null,
    selectedLinkId: null,
  },
)

const emit = defineEmits<{
  openCatalogPicker: []
  checkDrift: []
  saveDraft: [draft: OntologyDraft]
}>()

type BindTab = 'objects' | 'links' | 'metrics'
const activeTab = ref<BindTab>(props.selectedLinkId ? 'links' : 'objects')

watch(
  () => props.selectedLinkId,
  (id) => {
    if (id) activeTab.value = 'links'
  },
)

watch(
  () => props.selectedObjectId,
  (id) => {
    if (id && !props.selectedLinkId) activeTab.value = 'objects'
  },
)

const tableOptions = computed(() => {
  const set = new Set<string>(props.selectedTables)
  for (const key of Object.keys(props.driftReport?.tableSchemas ?? {})) set.add(key)
  for (const obj of props.draft.objects) {
    if (obj.binding?.primaryTableFqn) set.add(obj.binding.primaryTableFqn)
    for (const ext of obj.binding?.extensionTables ?? []) set.add(ext.tableFqn)
  }
  return Array.from(set).sort()
})

function tableSchema(fqn: string): CatalogTableDetail | null {
  return props.driftReport?.tableSchemas[fqn] ?? null
}

function columnsForTable(fqn: string): string[] {
  return tableSchema(fqn)?.columns.map((c) => c.name) ?? []
}

function columnsForObject(obj: ObjectTypeSpec | undefined): Array<{ tableFqn: string; column: string }> {
  if (!obj?.binding?.primaryTableFqn) return []
  const out: Array<{ tableFqn: string; column: string }> = []
  const fqns = [obj.binding.primaryTableFqn, ...obj.binding.extensionTables.map((e) => e.tableFqn)]
  for (const fqn of fqns) {
    for (const col of columnsForTable(fqn)) {
      out.push({ tableFqn: fqn, column: col })
    }
  }
  return out
}

function issuesForEntity(kind: string, id: string) {
  return (props.driftReport?.issues ?? []).filter(
    (issue) =>
      (issue.entityKind === kind && issue.entityId === id) ||
      (kind === 'object' && issue.parentObjectId === id && issue.severity === 'error'),
  )
}

function cloneAndMutate(mutator: (draft: OntologyDraft) => void): void {
  const next = JSON.parse(JSON.stringify(props.draft)) as OntologyDraft
  mutator(next)
  emit('saveDraft', next)
}

function updateObjectBinding(
  objectId: string,
  patch: Partial<{ primaryTableFqn: string; rowFilterSql: string; extensionTables: ExtensionTableJoin[] }>,
): void {
  cloneAndMutate((draft) => {
    const obj = draft.objects.find((o) => o.id === objectId)
    if (!obj) return
    const current = obj.binding ?? { primaryTableFqn: '', rowFilterSql: '', extensionTables: [] }
    obj.binding = { ...current, ...patch }
  })
}

function addExtensionTable(objectId: string): void {
  cloneAndMutate((draft) => {
    const obj = draft.objects.find((o) => o.id === objectId)
    if (!obj) return
    if (!obj.binding) {
      obj.binding = { primaryTableFqn: '', rowFilterSql: '', extensionTables: [] }
    }
    obj.binding.extensionTables.push({
      id: `ext_${Math.random().toString(36).slice(2, 8)}`,
      tableFqn: tableOptions.value[0] ?? '',
      alias: `ext_${obj.binding.extensionTables.length + 1}`,
      joinType: 'LEFT',
      primaryColumn: '',
      extensionColumn: '',
    })
  })
}

function removeExtensionTable(objectId: string, extId: string): void {
  cloneAndMutate((draft) => {
    const obj = draft.objects.find((o) => o.id === objectId)
    if (!obj?.binding) return
    obj.binding.extensionTables = obj.binding.extensionTables.filter((e) => e.id !== extId)
  })
}

function updatePropertyBinding(
  objectId: string,
  propId: string,
  patch: Partial<NonNullable<PropertySpec['binding']>>,
): void {
  cloneAndMutate((draft) => {
    const obj = draft.objects.find((o) => o.id === objectId)
    const prop = obj?.properties.find((p) => p.id === propId)
    if (!obj || !prop) return
    const current = prop.binding ?? {
      mode: 'column' as const,
      tableFqn: obj.binding?.primaryTableFqn ?? '',
      columnName: '',
      sqlExpression: '',
    }
    prop.binding = { ...current, ...patch }
  })
}

function updateLinkBinding(
  linkId: string,
  patch: Partial<NonNullable<LinkTypeSpec['binding']>>,
): void {
  cloneAndMutate((draft) => {
    const link = draft.links.find((l) => l.id === linkId)
    if (!link) return
    const current = link.binding ?? {
      mode: 'foreign_key' as const,
      joinColumns: [{ sourceColumn: '', targetColumn: '' }],
      bridgeTableFqn: '',
      sourceKeyColumn: '',
      bridgeSourceColumn: '',
      bridgeTargetColumn: '',
      targetKeyColumn: '',
    }
    link.binding = { ...current, ...patch }
  })
}

function addFkPair(link: LinkTypeSpec): void {
  const existingPairs = link.binding?.joinColumns ?? []
  updateLinkBinding(link.id, {
    mode: 'foreign_key',
    joinColumns: [...existingPairs, { sourceColumn: '', targetColumn: '' }],
  })
}

function updateMetricBinding(metricId: string, patch: Partial<MetricSpec>): void {
  cloneAndMutate((draft) => {
    const m = draft.metrics.find((item) => item.id === metricId)
    if (!m) return
    Object.assign(m, patch)
  })
}

function updateFilterBinding(filterId: string, patch: Partial<BusinessFilterSpec>): void {
  cloneAndMutate((draft) => {
    const f = draft.businessFilters.find((item) => item.id === filterId)
    if (!f) return
    Object.assign(f, patch)
  })
}

function objById(id: string): ObjectTypeSpec | undefined {
  return props.draft.objects.find((o) => o.id === id)
}
</script>

<template>
  <section
    class="bindings-panel"
    :class="embedded ? 'bindings-panel--embedded' : 'panel'"
    aria-label="Physical catalog bindings and drift inspector"
  >
    <!-- Top Scope & Drift Bar -->
    <div class="scope-bar">
      <div class="scope-bar__left">
        <span class="scope-title">
          <Database :size="14" />
          Catalog Scope ({{ selectedTables.length }} tables)
        </span>
        <div class="scope-chips">
          <code v-for="fqn in selectedTables.slice(0, 6)" :key="fqn" class="scope-chip">
            {{ fqn.split('.').slice(-2).join('.') }}
          </code>
          <span v-if="selectedTables.length > 6" class="scope-more">
            +{{ selectedTables.length - 6 }} more
          </span>
        </div>
      </div>

      <div class="scope-bar__actions">
        <button type="button" class="btn-sec" @click="emit('openCatalogPicker')">
          <Plus :size="13" />
          Pick Catalog Tables
        </button>
        <button
          type="button"
          class="btn-sec"
          :disabled="driftLoading"
          @click="emit('checkDrift')"
        >
          <Loader2 v-if="driftLoading" :size="13" class="spin" />
          <RefreshCw v-else :size="13" />
          Check Schema Drift
        </button>
      </div>
    </div>

    <!-- Drift Summary Strip -->
    <div
      v-if="driftReport"
      class="drift-strip"
      :class="
        driftReport.totalErrors > 0
          ? 'drift-strip--error'
          : driftReport.totalWarnings > 0
            ? 'drift-strip--warn'
            : 'drift-strip--ok'
      "
    >
      <component :is="driftReport.totalErrors > 0 ? AlertTriangle : CheckCircle2" :size="14" />
      <span v-if="!driftReport.openMetadataConnected">
        OpenMetadata not connected ({{ driftReport.connectionError }})
      </span>
      <span v-else-if="driftReport.totalErrors === 0 && driftReport.totalWarnings === 0">
        All physical bindings verified cleanly against live OpenMetadata schemas.
      </span>
      <span v-else>
        Drift inspection: <strong>{{ driftReport.totalErrors }} schema error(s)</strong>,
        <strong>{{ driftReport.totalWarnings }} unbound warning(s)</strong>.
      </span>
    </div>

    <div class="bind-tabs">
      <button
        type="button"
        class="bind-tab"
        :class="{ 'is-active': activeTab === 'objects' }"
        @click="activeTab = 'objects'"
      >
        Objects &amp; Properties ({{ draft.objects.length }})
      </button>
      <button
        type="button"
        class="bind-tab"
        :class="{ 'is-active': activeTab === 'links' }"
        @click="activeTab = 'links'"
      >
        Links ({{ draft.links.length }})
      </button>
      <button
        type="button"
        class="bind-tab"
        :class="{ 'is-active': activeTab === 'metrics' }"
        @click="activeTab = 'metrics'"
      >
        Metrics &amp; Filters ({{ draft.metrics.length + draft.businessFilters.length }})
      </button>
    </div>

    <div class="bind-body">
      <!-- OBJECT & PROPERTY BINDINGS -->
      <template v-if="activeTab === 'objects'">
        <div
          v-for="obj in draft.objects"
          :key="obj.id"
          class="bind-card"
          :class="{
            'is-selected': selectedObjectId === obj.id,
            'has-drift': issuesForEntity('object', obj.id).some((i) => i.severity === 'error'),
          }"
        >
          <header class="bind-card__head">
            <div>
              <strong>{{ obj.displayName }}</strong>
              <code>{{ obj.apiName }}</code>
            </div>
            <span
              v-if="issuesForEntity('object', obj.id).some((i) => i.severity === 'error')"
              class="drift-badge"
            >
              <AlertTriangle :size="11" /> Schema Drift
            </span>
          </header>

          <div
            v-for="issue in issuesForEntity('object', obj.id).filter((i) => i.severity === 'error')"
            :key="issue.id"
            class="issue-line"
          >
            {{ issue.message }}
          </div>

          <div class="form-row-2">
            <label class="field">
              <span>Primary Table / View FQN</span>
              <input
                :value="obj.binding?.primaryTableFqn ?? ''"
                list="catalog-table-options"
                placeholder="service.db.schema.table"
                @change="
                  updateObjectBinding(obj.id, {
                    primaryTableFqn: ($event.target as HTMLInputElement).value.trim(),
                  })
                "
              />
            </label>
            <label class="field">
              <span>Optional WHERE Row Filter (Sub-entity)</span>
              <input
                :value="obj.binding?.rowFilterSql ?? ''"
                placeholder="e.g. account_type = 'LOAN'"
                @change="
                  updateObjectBinding(obj.id, {
                    rowFilterSql: ($event.target as HTMLInputElement).value.trim(),
                  })
                "
              />
            </label>
          </div>

          <!-- 1:1 Extension Tables -->
          <div class="sub-block">
            <div class="sub-block__head">
              <span>1:1 Extension Tables</span>
              <button type="button" class="mini-btn" @click="addExtensionTable(obj.id)">
                <Plus :size="11" /> Add Extension Join
              </button>
            </div>
            <div
              v-for="ext in obj.binding?.extensionTables ?? []"
              :key="ext.id"
              class="ext-row"
            >
              <input
                :value="ext.tableFqn"
                list="catalog-table-options"
                placeholder="Extension Table FQN"
                @change="
                  updateObjectBinding(obj.id, {
                    extensionTables: (obj.binding?.extensionTables ?? []).map((e) =>
                      e.id === ext.id
                        ? { ...e, tableFqn: ($event.target as HTMLInputElement).value.trim() }
                        : e,
                    ),
                  })
                "
              />
              <select
                :value="ext.joinType"
                @change="
                  updateObjectBinding(obj.id, {
                    extensionTables: (obj.binding?.extensionTables ?? []).map((e) =>
                      e.id === ext.id
                        ? {
                            ...e,
                            joinType: ($event.target as HTMLSelectElement).value as 'LEFT' | 'INNER',
                          }
                        : e,
                    ),
                  })
                "
              >
                <option value="LEFT">LEFT JOIN</option>
                <option value="INNER">INNER JOIN</option>
              </select>
              <input
                :value="ext.primaryColumn"
                placeholder="primary_col"
                @change="
                  updateObjectBinding(obj.id, {
                    extensionTables: (obj.binding?.extensionTables ?? []).map((e) =>
                      e.id === ext.id
                        ? { ...e, primaryColumn: ($event.target as HTMLInputElement).value.trim() }
                        : e,
                    ),
                  })
                "
              />
              <input
                :value="ext.extensionColumn"
                placeholder="ext_col"
                @change="
                  updateObjectBinding(obj.id, {
                    extensionTables: (obj.binding?.extensionTables ?? []).map((e) =>
                      e.id === ext.id
                        ? { ...e, extensionColumn: ($event.target as HTMLInputElement).value.trim() }
                        : e,
                    ),
                  })
                "
              />
              <button
                type="button"
                class="icon-del"
                @click="removeExtensionTable(obj.id, ext.id)"
              >
                <Trash2 :size="12" />
              </button>
            </div>
          </div>

          <!-- Property Column / Expression Mappings -->
          <div v-if="obj.properties.length > 0" class="sub-block">
            <div class="sub-block__head">
              <span>Property Physical Bindings</span>
            </div>
            <div v-for="prop in obj.properties" :key="prop.id" class="prop-bind-row">
              <div class="prop-bind-label">
                <span>{{ prop.displayName }}</span>
                <code>{{ prop.dataType }}</code>
              </div>
              <select
                :value="prop.binding?.mode ?? 'column'"
                @change="
                  updatePropertyBinding(obj.id, prop.id, {
                    mode: ($event.target as HTMLSelectElement).value as 'column' | 'expression',
                  })
                "
              >
                <option value="column">Physical Column</option>
                <option value="expression">Scalar SQL Expr</option>
              </select>

              <template v-if="(prop.binding?.mode ?? 'column') === 'column'">
                <input
                  :value="prop.binding?.columnName ?? ''"
                  :list="`cols-${obj.id}`"
                  placeholder="column_name"
                  @change="
                    updatePropertyBinding(obj.id, prop.id, {
                      mode: 'column',
                      tableFqn: prop.binding?.tableFqn || obj.binding?.primaryTableFqn || '',
                      columnName: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </template>
              <template v-else>
                <input
                  :value="prop.binding?.sqlExpression ?? ''"
                  placeholder="e.g. CONCAT(first_name, ' ', last_name)"
                  @change="
                    updatePropertyBinding(obj.id, prop.id, {
                      mode: 'expression',
                      sqlExpression: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </template>
            </div>
            <datalist :id="`cols-${obj.id}`">
              <option
                v-for="item in columnsForObject(obj)"
                :key="`${item.tableFqn}.${item.column}`"
                :value="item.column"
              />
            </datalist>
          </div>
        </div>
      </template>

      <!-- LINK BINDINGS -->
      <template v-else-if="activeTab === 'links'">
        <div
          v-for="link in draft.links"
          :key="link.id"
          class="bind-card"
          :class="{
            'is-selected': selectedLinkId === link.id,
            'has-drift': issuesForEntity('link', link.id).some((i) => i.severity === 'error'),
          }"
        >
          <header class="bind-card__head">
            <div>
              <Link2 :size="13" />
              <strong>{{ link.displayName }}</strong>
              <code>
                {{ objById(link.sourceObjectId)?.displayName }} →
                {{ objById(link.targetObjectId)?.displayName }} ({{ link.cardinality }})
              </code>
            </div>
            <select
              :value="link.binding?.mode ?? 'foreign_key'"
              @change="
                updateLinkBinding(link.id, {
                  mode: ($event.target as HTMLSelectElement).value as 'foreign_key' | 'bridge_table',
                })
              "
            >
              <option value="foreign_key">Direct FK Column Pairs</option>
              <option value="bridge_table">M:N Bridge Table</option>
            </select>
          </header>

          <div
            v-for="issue in issuesForEntity('link', link.id).filter((i) => i.severity === 'error')"
            :key="issue.id"
            class="issue-line"
          >
            {{ issue.message }}
          </div>

          <template v-if="(link.binding?.mode ?? 'foreign_key') === 'foreign_key'">
            <div
              v-for="(pair, idx) in link.binding?.joinColumns ?? [{ sourceColumn: '', targetColumn: '' }]"
              :key="idx"
              class="form-row-2"
            >
              <label class="field">
                <span>Source Column</span>
                <input
                  :value="pair.sourceColumn"
                  placeholder="e.g. customer_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'foreign_key',
                      joinColumns: (
                        link.binding?.joinColumns ?? [{ sourceColumn: '', targetColumn: '' }]
                      ).map((p, i) =>
                        i === idx
                          ? { ...p, sourceColumn: ($event.target as HTMLInputElement).value.trim() }
                          : p,
                      ),
                    })
                  "
                />
              </label>
              <label class="field">
                <span>Target Column</span>
                <input
                  :value="pair.targetColumn"
                  placeholder="e.g. customer_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'foreign_key',
                      joinColumns: (
                        link.binding?.joinColumns ?? [{ sourceColumn: '', targetColumn: '' }]
                      ).map((p, i) =>
                        i === idx
                          ? { ...p, targetColumn: ($event.target as HTMLInputElement).value.trim() }
                          : p,
                      ),
                    })
                  "
                />
              </label>
            </div>
            <button type="button" class="mini-btn" @click="addFkPair(link)">
              <Plus :size="11" /> Add Join Column Pair
            </button>
          </template>

          <template v-else>
            <label class="field">
              <span>Bridge Table FQN</span>
              <input
                :value="link.binding?.bridgeTableFqn ?? ''"
                list="catalog-table-options"
                placeholder="service.db.schema.bridge_table"
                @change="
                  updateLinkBinding(link.id, {
                    mode: 'bridge_table',
                    bridgeTableFqn: ($event.target as HTMLInputElement).value.trim(),
                  })
                "
              />
            </label>
            <div class="form-row-4">
              <label class="field">
                <span>Source PK Col</span>
                <input
                  :value="link.binding?.sourceKeyColumn ?? ''"
                  placeholder="source_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'bridge_table',
                      sourceKeyColumn: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </label>
              <label class="field">
                <span>Bridge Src Col</span>
                <input
                  :value="link.binding?.bridgeSourceColumn ?? ''"
                  placeholder="src_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'bridge_table',
                      bridgeSourceColumn: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </label>
              <label class="field">
                <span>Bridge Dst Col</span>
                <input
                  :value="link.binding?.bridgeTargetColumn ?? ''"
                  placeholder="dst_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'bridge_table',
                      bridgeTargetColumn: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </label>
              <label class="field">
                <span>Target PK Col</span>
                <input
                  :value="link.binding?.targetKeyColumn ?? ''"
                  placeholder="target_id"
                  @change="
                    updateLinkBinding(link.id, {
                      mode: 'bridge_table',
                      targetKeyColumn: ($event.target as HTMLInputElement).value.trim(),
                    })
                  "
                />
              </label>
            </div>
          </template>
        </div>
      </template>

      <!-- METRIC & FILTER BINDINGS -->
      <template v-else>
        <div
          v-for="m in draft.metrics"
          :key="m.id"
          class="bind-card"
          :class="{ 'has-drift': issuesForEntity('metric', m.id).some((i) => i.severity === 'error') }"
        >
          <header class="bind-card__head">
            <strong>Metric: {{ m.displayName }}</strong>
            <code>{{ m.apiName }}</code>
          </header>
          <div
            v-for="issue in issuesForEntity('metric', m.id).filter((i) => i.severity === 'error')"
            :key="issue.id"
            class="issue-line"
          >
            {{ issue.message }}
          </div>
          <div class="form-row-2">
            <label class="field">
              <span>Source Table FQNs (comma-separated)</span>
              <input
                :value="m.sourceTableFqns.join(', ')"
                placeholder="prod_pg.core_bank.lending.loans"
                @change="
                  updateMetricBinding(m.id, {
                    sourceTableFqns: ($event.target as HTMLInputElement).value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                "
              />
            </label>
            <label class="field">
              <span>Source Column FQNs (comma-separated)</span>
              <input
                :value="m.sourceColumnFqns.join(', ')"
                placeholder="prod_pg.core_bank.lending.loans.principal_amount"
                @change="
                  updateMetricBinding(m.id, {
                    sourceColumnFqns: ($event.target as HTMLInputElement).value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                "
              />
            </label>
          </div>
          <label class="field">
            <span>SQL Expression</span>
            <input
              :value="m.sqlExpression"
              @change="
                updateMetricBinding(m.id, {
                  sqlExpression: ($event.target as HTMLInputElement).value.trim(),
                })
              "
            />
          </label>
        </div>

        <div
          v-for="f in draft.businessFilters"
          :key="f.id"
          class="bind-card"
          :class="{
            'has-drift': issuesForEntity('businessFilter', f.id).some((i) => i.severity === 'error'),
          }"
        >
          <header class="bind-card__head">
            <strong>Business Filter: {{ f.displayName }}</strong>
            <code>{{ objById(f.objectTypeId)?.displayName }}</code>
          </header>
          <div
            v-for="issue in issuesForEntity('businessFilter', f.id).filter((i) => i.severity === 'error')"
            :key="issue.id"
            class="issue-line"
          >
            {{ issue.message }}
          </div>
          <div class="form-row-2">
            <label class="field">
              <span>Source Table FQNs (comma-separated)</span>
              <input
                :value="f.sourceTableFqns.join(', ')"
                @change="
                  updateFilterBinding(f.id, {
                    sourceTableFqns: ($event.target as HTMLInputElement).value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                "
              />
            </label>
            <label class="field">
              <span>Source Column FQNs (comma-separated)</span>
              <input
                :value="f.sourceColumnFqns.join(', ')"
                @change="
                  updateFilterBinding(f.id, {
                    sourceColumnFqns: ($event.target as HTMLInputElement).value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                "
              />
            </label>
          </div>
          <label class="field">
            <span>WHERE Predicate</span>
            <input
              :value="f.whereSql"
              @change="
                updateFilterBinding(f.id, {
                  whereSql: ($event.target as HTMLInputElement).value.trim(),
                })
              "
            />
          </label>
        </div>
      </template>

      <datalist id="catalog-table-options">
        <option v-for="fqn in tableOptions" :key="fqn" :value="fqn" />
      </datalist>
    </div>

    <div v-if="saving" class="saving-pill">
      <Save :size="12" /> Saving bindings…
    </div>
  </section>
</template>

<style scoped>
.bindings-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

.bindings-panel--embedded {
  flex: 1;
  border: none;
  border-radius: 0;
  box-shadow: none;
  background: transparent;
}

.scope-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  flex-wrap: wrap;
}

.scope-bar__left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.scope-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 700;
}

.scope-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.scope-chip {
  padding: 2px 7px;
  border-radius: 6px;
  background: #eef2ff;
  color: #4338ca;
  font-family: var(--font-mono);
  font-size: 11px;
}

.scope-more {
  font-size: 11px;
  color: var(--text-muted);
}

.scope-bar__actions {
  display: flex;
  gap: 6px;
}

.btn-sec {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: #fff;
  font-size: 12px;
  font-weight: 600;
}

.drift-strip {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  font-size: 12px;
  border-bottom: 1px solid var(--border);
}

.drift-strip--ok {
  background: var(--success-soft);
  color: #065f46;
}

.drift-strip--warn {
  background: #fffbeb;
  color: #92400e;
}

.drift-strip--error {
  background: var(--danger-soft);
  color: #991b1b;
}

.bind-tabs {
  display: flex;
  gap: 6px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
}

.bind-tab {
  height: 30px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}

.bind-tab.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
  border-color: #c7d2fe;
}

.bind-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bind-card {
  padding: 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bind-card.is-selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.bind-card.has-drift {
  border-color: #fca5a5;
  background: #fffafa;
}

.bind-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.bind-card__head div {
  display: flex;
  align-items: center;
  gap: 6px;
}

.bind-card__head code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
}

.drift-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 11px;
  font-weight: 700;
}

.issue-line {
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 11.5px;
}

.form-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.form-row-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.field span {
  font-size: 11px;
  font-weight: 650;
  color: var(--text-secondary);
}

.field input,
.field select,
.ext-row input,
.ext-row select,
.prop-bind-row input,
.prop-bind-row select {
  padding: 5px 8px;
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  background: #fff;
  font-size: 12px;
}

.sub-block {
  padding-top: 6px;
  border-top: 1px dashed var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sub-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-muted);
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface-soft);
  font-size: 11px;
  font-weight: 600;
  width: fit-content;
}

.ext-row {
  display: grid;
  grid-template-columns: 1.5fr 0.7fr 0.9fr 0.9fr 26px;
  gap: 6px;
  align-items: center;
}

.prop-bind-row {
  display: grid;
  grid-template-columns: 1.1fr 0.8fr 1.4fr;
  gap: 6px;
  align-items: center;
}

.prop-bind-label {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
}

.prop-bind-label code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
}

.icon-del {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--danger);
}

.saving-pill {
  position: absolute;
  bottom: 10px;
  right: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
}
</style>
