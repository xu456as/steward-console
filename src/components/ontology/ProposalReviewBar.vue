<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  ArrowRight,
  BarChart3,
  Box,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Code2,
  Database,
  Filter,
  KeyRound,
  Link2,
  Pencil,
  Sparkles,
  Tag,
  X,
  XCircle,
} from 'lucide-vue-next'
import type { ObjectTypeSpec, OntologyProposalBatch, ProposalEntityType, ProposalItem } from '@shared'

const props = withDefaults(
  defineProps<{
    batch: OntologyProposalBatch
    saving?: boolean
    objects?: ObjectTypeSpec[]
  }>(),
  {
    saving: false,
    objects: () => [],
  },
)

const emit = defineEmits<{
  acceptItem: [itemId: string]
  rejectItem: [itemId: string]
  editItem: [payload: { itemId: string; after: Record<string, unknown> }]
  acceptAll: []
  rejectAll: []
}>()

const expanded = ref(false)
const rawJsonOpen = reactive<Record<string, boolean>>({})
const expandedProps = reactive<Record<string, boolean>>({})

const editingItemId = ref<string | null>(null)
const editMode = ref<'form' | 'json'>('form')
const editDraft = ref<Record<string, unknown>>({})
const editJsonText = ref('')
const editError = ref<string | null>(null)

const pendingItems = computed(() => props.batch.items.filter((i) => i.status === 'pending'))

const entityBreakdown = computed(() => {
  const counts: Record<string, number> = {}
  for (const item of pendingItems.value) {
    const label = entityLabel(item.entityType)
    counts[label] = (counts[label] ?? 0) + 1
  }
  return Object.entries(counts).map(([label, count]) => ({ label, count }))
})

const objectNameMap = computed(() => {
  const map = new Map<string, string>()
  for (const obj of props.objects) {
    map.set(obj.id, obj.displayName)
  }
  for (const item of props.batch.items) {
    if (item.entityType === 'object' && item.after) {
      const id = str(item.after.id) || item.targetId
      const name = str(item.after.displayName)
      if (id && name) map.set(id, name)
    }
  }
  return map
})

function str(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function strArr(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : []
}

function rec(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null
}

function shortFqn(fqn: string): string {
  const parts = fqn.split('.')
  return parts.length >= 2 ? parts.slice(-2).join('.') : fqn
}

function resolveObjectName(objectId: string): string {
  if (!objectId) return 'Unknown Object'
  return (
    objectNameMap.value.get(objectId) ??
    objectId
      .replace(/^obj_/i, '')
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  )
}

function entityLabel(type: ProposalEntityType): string {
  switch (type) {
    case 'object':
      return 'Object Type'
    case 'property':
      return 'Property'
    case 'link':
      return 'Link Type'
    case 'metric':
      return 'Metric'
    case 'businessFilter':
      return 'Business Filter'
    case 'binding':
      return 'Physical Binding'
  }
}

function entityIcon(type: ProposalEntityType) {
  switch (type) {
    case 'object':
      return Box
    case 'property':
      return Tag
    case 'link':
      return Link2
    case 'metric':
      return BarChart3
    case 'businessFilter':
      return Filter
    case 'binding':
      return Database
  }
}

function changeLabel(changeType: ProposalItem['changeType']): string {
  if (changeType === 'add') return 'Add'
  if (changeType === 'modify') return 'Modify'
  return 'Delete'
}

interface ParsedProp {
  id: string
  displayName: string
  apiName: string
  dataType: string
  isPrimaryKey: boolean
  isTitle: boolean
  columnName: string
  sqlExpression: string
  enumValues: string[]
}

function getObjectProps(payload: Record<string, unknown> | null): ParsedProp[] {
  if (!payload || !Array.isArray(payload.properties)) return []
  return payload.properties
    .map((raw) => rec(raw))
    .filter((p): p is Record<string, unknown> => p !== null)
    .map((p) => {
      const binding = rec(p.binding)
      const enums = Array.isArray(p.enumDescriptions)
        ? p.enumDescriptions
            .map((e) => str(rec(e)?.value))
            .filter(Boolean)
        : []
      return {
        id: str(p.id) || str(p.apiName),
        displayName: str(p.displayName) || str(p.apiName),
        apiName: str(p.apiName),
        dataType: str(p.dataType) || 'STRING',
        isPrimaryKey: Boolean(p.isPrimaryKey),
        isTitle: Boolean(p.isTitle),
        columnName: str(binding?.columnName),
        sqlExpression: str(binding?.sqlExpression),
        enumValues: enums,
      }
    })
}

function getLinkBindingSummary(payload: Record<string, unknown> | null): string {
  const b = rec(payload?.binding)
  if (!b) return 'Unbound (logical link)'
  if (b.mode === 'bridge_table' && str(b.bridgeTableFqn)) {
    return `Bridge: ${shortFqn(str(b.bridgeTableFqn))} (${str(b.sourceKeyColumn)} → ${str(b.bridgeSourceColumn)} / ${str(b.bridgeTargetColumn)} → ${str(b.targetKeyColumn)})`
  }
  if (Array.isArray(b.joinColumns) && b.joinColumns.length > 0) {
    const pairs = b.joinColumns
      .map((p) => rec(p))
      .filter((p): p is Record<string, unknown> => p !== null)
      .map((p) => `${str(p.sourceColumn)} = ${str(p.targetColumn)}`)
      .filter((s) => s !== ' = ')
    if (pairs.length > 0) return `FK Join: ${pairs.join(' AND ')}`
  }
  return 'Unbound (logical link)'
}

interface FieldDiffRow {
  label: string
  before: string
  after: string
}

const FRIENDLY_FIELD_LABELS: Record<string, string> = {
  displayName: 'Display Name',
  apiName: 'API Name',
  description: 'Description',
  synonyms: 'Synonyms',
  dataType: 'Data Type',
  cardinality: 'Cardinality',
  direction: 'Direction',
  unit: 'Unit',
  granularity: 'Granularity',
  sqlExpression: 'SQL Formula',
  whereSql: 'WHERE Filter',
  primaryTableFqn: 'Primary Table',
  rowFilterSql: 'Row Filter',
  columnName: 'Bound Column',
}

function formatDiffVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—'
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val)
  if (Array.isArray(val)) {
    if (val.length === 0) return '—'
    if (val.every((v) => typeof v === 'string')) return val.join(', ')
    return `${val.length} item(s)`
  }
  const obj = rec(val)
  if (obj && str(obj.primaryTableFqn)) return shortFqn(str(obj.primaryTableFqn))
  if (obj && str(obj.columnName)) return `${shortFqn(str(obj.tableFqn))}.${str(obj.columnName)}`
  return JSON.stringify(val)
}

function getFieldDiffs(item: ProposalItem): FieldDiffRow[] {
  if (!item.before || !item.after) return []
  const keys = new Set([...Object.keys(item.before), ...Object.keys(item.after)])
  const ignore = new Set(['id', 'position', 'properties'])
  const rows: FieldDiffRow[] = []
  for (const key of keys) {
    if (ignore.has(key)) continue
    const bVal = item.before[key]
    const aVal = item.after[key]
    if (JSON.stringify(bVal ?? null) === JSON.stringify(aVal ?? null)) continue
    rows.push({
      label: FRIENDLY_FIELD_LABELS[key] ?? key,
      before: formatDiffVal(bVal),
      after: formatDiffVal(aVal),
    })
  }
  return rows
}

function toggleRawJson(itemId: string): void {
  rawJsonOpen[itemId] = !rawJsonOpen[itemId]
}

function openEdit(item: ProposalItem): void {
  editingItemId.value = item.id
  editMode.value = 'form'
  editDraft.value = JSON.parse(JSON.stringify(item.after ?? {})) as Record<string, unknown>
  editJsonText.value = JSON.stringify(item.after ?? {}, null, 2)
  editError.value = null
}

function switchEditMode(mode: 'form' | 'json'): void {
  editError.value = null
  if (mode === 'json') {
    editJsonText.value = JSON.stringify(editDraft.value, null, 2)
    editMode.value = 'json'
  } else {
    try {
      editDraft.value = JSON.parse(editJsonText.value) as Record<string, unknown>
      editMode.value = 'form'
    } catch (err) {
      editError.value = err instanceof Error ? err.message : 'Invalid JSON'
    }
  }
}

function saveEdit(itemId: string): void {
  try {
    const parsed =
      editMode.value === 'json'
        ? (JSON.parse(editJsonText.value) as Record<string, unknown>)
        : (JSON.parse(JSON.stringify(editDraft.value)) as Record<string, unknown>)
    emit('editItem', { itemId, after: parsed })
    editingItemId.value = null
    editError.value = null
  } catch (err) {
    editError.value = err instanceof Error ? err.message : 'Invalid JSON'
  }
}
</script>

<template>
  <section v-if="pendingItems.length > 0" class="proposal-bar panel" aria-label="Pending AI proposals">
    <header class="proposal-head">
      <button type="button" class="head-toggle" @click="expanded = !expanded">
        <Sparkles :size="15" class="spark-icon" />
        <strong>
          {{ pendingItems.length }} Pending AI Modeling Proposal{{
            pendingItems.length === 1 ? '' : 's'
          }}
        </strong>
        <span class="breakdown-pills">
          <span v-for="b in entityBreakdown" :key="b.label" class="breakdown-pill">
            {{ b.count }} {{ b.label }}
          </span>
        </span>
        <component :is="expanded ? ChevronUp : ChevronDown" :size="14" />
      </button>

      <div class="bulk-actions">
        <button
          type="button"
          class="btn-accept-all"
          :disabled="saving"
          @click="emit('acceptAll')"
        >
          <CheckCheck :size="14" />
          Accept All
        </button>
        <button
          type="button"
          class="btn-reject-all"
          :disabled="saving"
          @click="emit('rejectAll')"
        >
          <XCircle :size="14" />
          Reject All
        </button>
      </div>
    </header>

    <div v-if="expanded" class="proposal-list">
      <article
        v-for="item in pendingItems"
        :key="item.id"
        class="proposal-item"
        :class="`proposal-item--${item.changeType}`"
      >
        <div class="item-top">
          <div class="item-meta">
            <span class="change-pill" :class="`change-pill--${item.changeType}`">
              {{ changeLabel(item.changeType) }}
            </span>
            <span class="entity-pill">
              <component :is="entityIcon(item.entityType)" :size="11" />
              {{ entityLabel(item.entityType) }}
            </span>
            <strong class="item-title">{{ item.title }}</strong>
          </div>

          <div class="item-actions">
            <button
              type="button"
              class="mini-btn mini-btn--ghost"
              :class="{ 'is-active': rawJsonOpen[item.id] }"
              title="Toggle raw JSON view"
              @click="toggleRawJson(item.id)"
            >
              <Code2 :size="12" />
              {{ rawJsonOpen[item.id] ? 'Visual' : 'JSON' }}
            </button>
            <button
              v-if="item.after && item.changeType !== 'delete'"
              type="button"
              class="mini-btn"
              title="Edit before accepting"
              @click="openEdit(item)"
            >
              <Pencil :size="12" /> Edit
            </button>
            <button
              type="button"
              class="mini-btn mini-btn--ok"
              :disabled="saving"
              @click="emit('acceptItem', item.id)"
            >
              <Check :size="12" /> Accept
            </button>
            <button
              type="button"
              class="mini-btn mini-btn--no"
              :disabled="saving"
              @click="emit('rejectItem', item.id)"
            >
              <X :size="12" /> Reject
            </button>
          </div>
        </div>

        <p v-if="item.rationale" class="rationale-line">{{ item.rationale }}</p>

        <!-- Inline Editor -->
        <div v-if="editingItemId === item.id" class="edit-box">
          <div class="edit-mode-bar">
            <button
              type="button"
              class="edit-tab"
              :class="{ 'is-active': editMode === 'form' }"
              @click="switchEditMode('form')"
            >
              Form Editor
            </button>
            <button
              type="button"
              class="edit-tab"
              :class="{ 'is-active': editMode === 'json' }"
              @click="switchEditMode('json')"
            >
              Raw JSON
            </button>
          </div>

          <div v-if="editMode === 'form'" class="edit-form-grid">
            <label v-if="'displayName' in editDraft" class="edit-field">
              <span>Display Name</span>
              <input v-model="editDraft.displayName" />
            </label>
            <label v-if="'apiName' in editDraft" class="edit-field">
              <span>API Name</span>
              <input v-model="editDraft.apiName" />
            </label>
            <label v-if="'description' in editDraft" class="edit-field edit-field--full">
              <span>Business Description</span>
              <input v-model="editDraft.description" />
            </label>
            <label v-if="'sqlExpression' in editDraft" class="edit-field edit-field--full">
              <span>SQL Formula</span>
              <input v-model="editDraft.sqlExpression" class="mono-input" />
            </label>
            <label v-if="'whereSql' in editDraft" class="edit-field edit-field--full">
              <span>WHERE Filter</span>
              <input v-model="editDraft.whereSql" class="mono-input" />
            </label>
            <label v-if="'unit' in editDraft" class="edit-field">
              <span>Unit</span>
              <input v-model="editDraft.unit" />
            </label>
            <label v-if="'granularity' in editDraft" class="edit-field">
              <span>Granularity</span>
              <input v-model="editDraft.granularity" />
            </label>
          </div>

          <textarea v-else v-model="editJsonText" rows="6" class="json-editor"></textarea>

          <p v-if="editError" class="edit-error">{{ editError }}</p>
          <div class="edit-actions">
            <button type="button" class="mini-btn" @click="editingItemId = null">Cancel</button>
            <button type="button" class="mini-btn mini-btn--ok" @click="saveEdit(item.id)">
              Save Changes
            </button>
          </div>
        </div>

        <!-- Optional Raw JSON Inspector -->
        <div v-else-if="rawJsonOpen[item.id]" class="diff-grid">
          <div v-if="item.before" class="diff-col diff-col--before">
            <span class="diff-label">Before (JSON)</span>
            <pre>{{ JSON.stringify(item.before, null, 2) }}</pre>
          </div>
          <div v-if="item.after" class="diff-col diff-col--after">
            <span class="diff-label">Proposed After (JSON)</span>
            <pre>{{ JSON.stringify(item.after, null, 2) }}</pre>
          </div>
        </div>

        <!-- Human-Friendly Visual Preview -->
        <div v-else class="human-preview">
          <!-- Field-level Diff for Modify proposals -->
          <div v-if="item.changeType === 'modify' && getFieldDiffs(item).length > 0" class="field-diff-list">
            <div v-for="d in getFieldDiffs(item)" :key="d.label" class="field-diff-row">
              <span class="fd-label">{{ d.label }}</span>
              <span class="fd-before">{{ d.before }}</span>
              <ArrowRight :size="12" class="fd-arrow" />
              <span class="fd-after">{{ d.after }}</span>
            </div>
          </div>

          <!-- Delete summary -->
          <div v-else-if="item.changeType === 'delete'" class="delete-card">
            <span>
              Will remove
              <strong>{{ str(item.before?.displayName) || item.targetId }}</strong>
              <code v-if="str(item.before?.apiName)" class="inline-code">{{ str(item.before?.apiName) }}</code>
            </span>
          </div>

          <!-- Object Type Card Preview -->
          <template v-else-if="item.entityType === 'object' && item.after">
            <div class="preview-summary-row">
              <span class="kv-pill kv-pill--name">
                <Box :size="11" />
                <strong>{{ str(item.after.displayName) }}</strong>
                <code v-if="str(item.after.apiName)">{{ str(item.after.apiName) }}</code>
              </span>
              <span v-if="str(rec(item.after.binding)?.primaryTableFqn)" class="kv-pill kv-pill--table">
                <Database :size="11" />
                Primary Table: <code>{{ shortFqn(str(rec(item.after.binding)?.primaryTableFqn)) }}</code>
              </span>
              <span v-if="str(rec(item.after.binding)?.rowFilterSql)" class="kv-pill kv-pill--sql">
                WHERE {{ str(rec(item.after.binding)?.rowFilterSql) }}
              </span>
              <span v-if="strArr(item.after.synonyms).length > 0" class="syn-list">
                Synonyms:
                <span v-for="syn in strArr(item.after.synonyms).slice(0, 4)" :key="syn" class="syn-chip">
                  {{ syn }}
                </span>
              </span>
            </div>

            <p v-if="str(item.after.description)" class="preview-desc">
              {{ str(item.after.description) }}
            </p>

            <div v-if="getObjectProps(item.after).length > 0" class="props-section">
              <div class="props-section__head">
                <span>Properties ({{ getObjectProps(item.after).length }})</span>
                <button
                  v-if="getObjectProps(item.after).length > 6"
                  type="button"
                  class="link-toggle"
                  @click="expandedProps[item.id] = !expandedProps[item.id]"
                >
                  {{ expandedProps[item.id] ? 'Collapse' : `Show all ${getObjectProps(item.after).length}` }}
                </button>
              </div>
              <div class="props-grid">
                <div
                  v-for="p in expandedProps[item.id]
                    ? getObjectProps(item.after)
                    : getObjectProps(item.after).slice(0, 6)"
                  :key="p.id"
                  class="prop-chip"
                  :class="{ 'is-pk': p.isPrimaryKey }"
                >
                  <KeyRound v-if="p.isPrimaryKey" :size="10" class="pk-ico" />
                  <span class="prop-chip__name">{{ p.displayName }}</span>
                  <span v-if="p.isTitle" class="prop-badge">Title</span>
                  <code class="prop-chip__type">{{ p.dataType }}</code>
                  <span v-if="p.columnName" class="prop-chip__col">← {{ p.columnName }}</span>
                </div>
              </div>
            </div>
          </template>

          <!-- Link Type Visual Arrow Preview -->
          <template v-else-if="item.entityType === 'link' && item.after">
            <div class="link-diagram">
              <span class="node-pill">{{ resolveObjectName(str(item.after.sourceObjectId)) }}</span>
              <span class="link-arrow">
                <span class="link-arrow__label">
                  {{ str(item.after.displayName) }}
                  <span class="card-badge">{{ str(item.after.cardinality) || '1:N' }}</span>
                </span>
                <ArrowRight :size="13" />
              </span>
              <span class="node-pill">{{ resolveObjectName(str(item.after.targetObjectId)) }}</span>
              <span class="kv-pill kv-pill--table">
                <Database :size="11" />
                {{ getLinkBindingSummary(item.after) }}
              </span>
            </div>
            <p v-if="str(item.after.description)" class="preview-desc">
              {{ str(item.after.description) }}
            </p>
          </template>

          <!-- Metric Card Preview -->
          <template v-else-if="item.entityType === 'metric' && item.after">
            <div class="preview-summary-row">
              <span class="kv-pill kv-pill--name">
                <BarChart3 :size="11" />
                <strong>{{ str(item.after.displayName) }}</strong>
                <code>{{ str(item.after.apiName) }}</code>
              </span>
              <span v-if="str(item.after.unit)" class="kv-pill">Unit: {{ str(item.after.unit) }}</span>
              <span v-if="str(item.after.granularity)" class="kv-pill">
                Granularity: {{ str(item.after.granularity) }}
              </span>
              <span v-if="str(item.after.objectTypeId)" class="kv-pill">
                Object: {{ resolveObjectName(str(item.after.objectTypeId)) }}
              </span>
            </div>
            <div v-if="str(item.after.sqlExpression)" class="formula-box">
              <span class="formula-label">SQL Formula</span>
              <code>{{ str(item.after.sqlExpression) }}</code>
            </div>
            <p v-if="str(item.after.description)" class="preview-desc">
              {{ str(item.after.description) }}
            </p>
            <div v-if="strArr(item.after.sourceTableFqns).length > 0" class="source-row">
              <span>Sources:</span>
              <code v-for="t in strArr(item.after.sourceTableFqns)" :key="t" class="source-chip">
                {{ shortFqn(t) }}
              </code>
            </div>
          </template>

          <!-- Business Filter Card Preview -->
          <template v-else-if="item.entityType === 'businessFilter' && item.after">
            <div class="preview-summary-row">
              <span class="kv-pill kv-pill--name">
                <Filter :size="11" />
                <strong>{{ str(item.after.displayName) }}</strong>
                <code>{{ str(item.after.apiName) }}</code>
              </span>
              <span v-if="str(item.after.objectTypeId)" class="kv-pill">
                Target Object: {{ resolveObjectName(str(item.after.objectTypeId)) }}
              </span>
            </div>
            <div v-if="str(item.after.whereSql)" class="formula-box formula-box--filter">
              <span class="formula-label">WHERE Clause</span>
              <code>{{ str(item.after.whereSql) }}</code>
            </div>
            <p v-if="str(item.after.description)" class="preview-desc">
              {{ str(item.after.description) }}
            </p>
          </template>

          <!-- Property Preview -->
          <template v-else-if="item.entityType === 'property' && item.after">
            <div class="preview-summary-row">
              <span class="kv-pill kv-pill--name">
                <strong>{{ str(item.after.displayName) }}</strong>
                <code>{{ str(item.after.apiName) }}</code>
              </span>
              <span class="kv-pill">Type: {{ str(item.after.dataType) || 'STRING' }}</span>
              <span v-if="item.parentObjectId" class="kv-pill">
                Object: {{ resolveObjectName(item.parentObjectId) }}
              </span>
              <span v-if="str(rec(item.after.binding)?.columnName)" class="kv-pill kv-pill--table">
                Column: <code>{{ str(rec(item.after.binding)?.columnName) }}</code>
              </span>
            </div>
            <p v-if="str(item.after.description)" class="preview-desc">
              {{ str(item.after.description) }}
            </p>
          </template>

          <!-- Physical Binding Preview -->
          <template v-else-if="item.after">
            <div class="preview-summary-row">
              <span v-if="str(item.after.primaryTableFqn)" class="kv-pill kv-pill--table">
                <Database :size="11" />
                Primary Table: <code>{{ shortFqn(str(item.after.primaryTableFqn)) }}</code>
              </span>
              <span v-if="str(item.after.columnName)" class="kv-pill kv-pill--table">
                Column: <code>{{ str(item.after.columnName) }}</code>
              </span>
              <span v-if="str(item.after.sqlExpression)" class="kv-pill kv-pill--sql">
                SQL: <code>{{ str(item.after.sqlExpression) }}</code>
              </span>
            </div>
          </template>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.proposal-bar {
  border-color: #a5b4fc;
  background: linear-gradient(180deg, #f8faff 0%, #ffffff 100%);
  flex-shrink: 0;
  overflow: hidden;
}

.proposal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.head-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: transparent;
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
}

.spark-icon {
  color: var(--accent);
}

.breakdown-pills {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.breakdown-pill {
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 600;
}

.bulk-actions {
  display: flex;
  gap: 6px;
}

.btn-accept-all {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: none;
  border-radius: 8px;
  background: #059669;
  color: #fff;
  font-size: 12px;
  font-weight: 650;
}

.btn-reject-all {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
  font-weight: 650;
}

.proposal-list {
  max-height: 290px;
  overflow-y: auto;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.proposal-item {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.proposal-item--add {
  border-left: 3.5px solid #10b981;
}

.proposal-item--modify {
  border-left: 3.5px solid #f59e0b;
}

.proposal-item--delete {
  border-left: 3.5px solid #ef4444;
}

.item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.item-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.item-title {
  color: var(--text);
}

.change-pill {
  padding: 1px 7px;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 700;
}

.change-pill--add {
  background: #d1fae5;
  color: #065f46;
}

.change-pill--modify {
  background: #fef3c7;
  color: #92400e;
}

.change-pill--delete {
  background: #fee2e2;
  color: #991b1b;
}

.entity-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.rationale-line {
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.4;
}

.item-actions {
  display: flex;
  gap: 5px;
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 25px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: #fff;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.mini-btn--ghost {
  border-color: transparent;
  background: var(--surface-soft);
  color: var(--text-muted);
}

.mini-btn--ghost.is-active {
  border-color: #c7d2fe;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.mini-btn--ok {
  border-color: #a7f3d0;
  background: #ecfdf5;
  color: #047857;
}

.mini-btn--no {
  border-color: #fecaca;
  background: #fef2f2;
  color: #b91c1c;
}

/* Human-Friendly Visual Preview */
.human-preview {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid var(--border);
}

.preview-summary-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
}

.kv-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #ffffff;
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 11.5px;
}

.kv-pill code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
}

.kv-pill--name {
  border-color: #c7d2fe;
  background: #eef2ff;
  color: #3730a3;
}

.kv-pill--name code {
  color: #4f46e5;
}

.kv-pill--table {
  border-color: #bae6fd;
  background: #f0f9ff;
  color: #0369a1;
}

.kv-pill--table code {
  color: #0c4a6e;
}

.kv-pill--sql {
  border-color: #fde68a;
  background: #fffbeb;
  color: #92400e;
  font-family: var(--font-mono);
  font-size: 11px;
}

.syn-list {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--text-muted);
}

.syn-chip {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: #e2e8f0;
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 550;
}

.preview-desc {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.45;
}

.props-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.props-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 650;
  color: var(--text-muted);
}

.link-toggle {
  border: none;
  background: transparent;
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.props-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.prop-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: #ffffff;
  font-size: 11px;
}

.prop-chip.is-pk {
  border-color: #fcd34d;
  background: #fffbeb;
}

.pk-ico {
  color: #d97706;
}

.prop-chip__name {
  font-weight: 650;
  color: var(--text);
}

.prop-badge {
  padding: 0 4px;
  border-radius: 4px;
  background: #e0e7ff;
  color: #4338ca;
  font-size: 9.5px;
  font-weight: 700;
}

.prop-chip__type {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-muted);
}

.prop-chip__col {
  font-family: var(--font-mono);
  font-size: 10px;
  color: #0369a1;
}

/* Link Diagram */
.link-diagram {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.node-pill {
  padding: 3px 9px;
  border-radius: 7px;
  border: 1px solid #c7d2fe;
  background: #eef2ff;
  color: #3730a3;
  font-size: 12px;
  font-weight: 700;
}

.link-arrow {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 650;
}

.link-arrow__label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: #ffffff;
  border: 1px solid var(--border-strong);
}

.card-badge {
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-muted);
  font-family: var(--font-mono);
  font-size: 10px;
}

/* Formula / SQL Box */
.formula-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  font-size: 11.5px;
}

.formula-box--filter {
  background: #fffbeb;
  border-color: #fde68a;
}

.formula-label {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--text-muted);
  white-space: nowrap;
}

.formula-box code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
  word-break: break-all;
}

.source-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
  color: var(--text-muted);
}

.source-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: #e2e8f0;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

/* Field Diff for Modify */
.field-diff-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-diff-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
}

.fd-label {
  min-width: 96px;
  font-weight: 700;
  color: var(--text-muted);
}

.fd-before {
  padding: 2px 7px;
  border-radius: 5px;
  background: #fee2e2;
  color: #991b1b;
  text-decoration: line-through;
}

.fd-arrow {
  color: var(--text-subtle);
}

.fd-after {
  padding: 2px 7px;
  border-radius: 5px;
  background: #dcfce7;
  color: #166534;
  font-weight: 600;
}

.delete-card {
  font-size: 12px;
  color: #991b1b;
}

.inline-code {
  margin-left: 5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: #fee2e2;
  font-family: var(--font-mono);
  font-size: 11px;
}

/* Raw JSON view */
.diff-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px;
}

.diff-col {
  padding: 6px 8px;
  border-radius: 7px;
  font-size: 11px;
}

.diff-col--before {
  background: #fef2f2;
}

.diff-col--after {
  background: #f0fdf4;
}

.diff-label {
  display: block;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  margin-bottom: 3px;
}

.diff-col pre {
  margin: 0;
  max-height: 150px;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
}

/* Inline Editor */
.edit-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #c7d2fe;
}

.edit-mode-bar {
  display: inline-flex;
  gap: 4px;
}

.edit-tab {
  padding: 2px 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: #fff;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 600;
}

.edit-tab.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.edit-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.edit-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.edit-field--full {
  grid-column: 1 / -1;
}

.edit-field span {
  font-size: 11px;
  font-weight: 650;
  color: var(--text-muted);
}

.edit-field input {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: #fff;
  font-size: 12px;
}

.mono-input {
  font-family: var(--font-mono);
}

.json-editor {
  width: 100%;
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 8px;
  border: 1px solid var(--accent);
  border-radius: 7px;
  background: #fff;
}

.edit-error {
  color: var(--danger);
  font-size: 11.5px;
}

.edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
</style>
