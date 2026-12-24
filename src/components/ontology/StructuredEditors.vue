<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  Boxes,
  Database,
  Filter,
  Gauge,
  KeyRound,
  Layers,
  Link2,
  Network,
  Pencil,
  Plus,
  Save,
  Table2,
  Trash2,
  X,
} from 'lucide-vue-next'
import BindingEditorPanel from '@/components/ontology/BindingEditorPanel.vue'
import type {
  BusinessFilterSpec,
  LinkCardinality,
  LinkDirection,
  LinkTypeSpec,
  MetricSpec,
  ObjectTypeSpec,
  OntologyDraft,
  PropertySpec,
  SchemaDriftReport,
} from '@shared'

export type EditorSection = 'models' | 'bindings'

const props = withDefaults(
  defineProps<{
    draft: OntologyDraft
    selectedObjectId: string | null
    selectedLinkId: string | null
    saving?: boolean
    closable?: boolean
    showViewToggle?: boolean
    viewMode?: 'canvas' | 'table'
    section?: EditorSection
    selectedTables?: string[]
    driftReport?: SchemaDriftReport | null
    driftLoading?: boolean
  }>(),
  {
    saving: false,
    closable: false,
    showViewToggle: false,
    viewMode: 'table',
    section: 'models',
    selectedTables: () => [],
    driftReport: null,
    driftLoading: false,
  },
)

const emit = defineEmits<{
  close: []
  switchView: [mode: 'canvas' | 'table']
  'update:section': [section: EditorSection]
  openCatalogPicker: []
  checkDrift: []
  saveDraft: [draft: OntologyDraft]
  selectObject: [objectId: string]
  selectLink: [linkId: string]
  upsertObject: [obj: ObjectTypeSpec]
  deleteObject: [payload: { objectId: string; cascade: boolean }]
  upsertProperty: [payload: { objectId: string; property: PropertySpec }]
  deleteProperty: [payload: { objectId: string; propertyId: string }]
  upsertLink: [link: LinkTypeSpec]
  deleteLink: [linkId: string]
  upsertMetric: [metric: MetricSpec]
  deleteMetric: [metricId: string]
  upsertFilter: [filter: BusinessFilterSpec]
  deleteFilter: [filterId: string]
}>()

const activeSection = ref<EditorSection>(props.section)

watch(
  () => props.section,
  (next) => {
    activeSection.value = next
  },
)

function selectSection(next: EditorSection): void {
  activeSection.value = next
  emit('update:section', next)
}

type EditorTab = 'objects' | 'links' | 'metrics'
const activeTab = ref<EditorTab>(props.selectedLinkId ? 'links' : 'objects')

const selectedObject = computed(
  () => props.draft.objects.find((o) => o.id === props.selectedObjectId) ?? props.draft.objects[0] ?? null,
)

function objectNameById(id: string): string {
  return props.draft.objects.find((o) => o.id === id)?.displayName ?? id
}

function isObjectBound(obj: ObjectTypeSpec): boolean {
  return Boolean(obj.binding?.primaryTableFqn?.trim())
}

function isLinkBound(link: LinkTypeSpec): boolean {
  const b = link.binding
  if (!b) return false
  const hasFk =
    b.mode === 'foreign_key' &&
    b.joinColumns.some((jc) => jc.sourceColumn.trim() && jc.targetColumn.trim())
  const hasBridge =
    b.mode === 'bridge_table' &&
    Boolean(
      b.bridgeTableFqn.trim() &&
        b.sourceKeyColumn.trim() &&
        b.bridgeSourceColumn.trim() &&
        b.bridgeTargetColumn.trim() &&
        b.targetKeyColumn.trim(),
    )
  return hasFk || hasBridge
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`
}

function toApiName(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'item'
}

// --- Object Type Form ---
const editingObjectId = ref<string | null>(null)
const showObjectForm = ref(false)
const objDisplayName = ref('')
const objApiName = ref('')
const objDescription = ref('')
const objSynonyms = ref('')
const cascadeConfirmObjectId = ref<string | null>(null)

function openNewObjectForm(): void {
  editingObjectId.value = null
  objDisplayName.value = ''
  objApiName.value = ''
  objDescription.value = ''
  objSynonyms.value = ''
  showObjectForm.value = true
  activeTab.value = 'objects'
}

function openEditObjectForm(obj: ObjectTypeSpec): void {
  editingObjectId.value = obj.id
  objDisplayName.value = obj.displayName
  objApiName.value = obj.apiName
  objDescription.value = obj.description
  objSynonyms.value = obj.synonyms.join(', ')
  showObjectForm.value = true
}

function submitObjectForm(): void {
  if (!objDisplayName.value.trim()) return
  const existing = editingObjectId.value
    ? props.draft.objects.find((o) => o.id === editingObjectId.value)
    : null
  const next: ObjectTypeSpec = {
    id: existing?.id ?? uid('obj'),
    displayName: objDisplayName.value.trim(),
    apiName: objApiName.value.trim() || toApiName(objDisplayName.value),
    description: objDescription.value.trim(),
    synonyms: objSynonyms.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    properties: existing?.properties ?? [],
    binding: existing?.binding ?? null,
    position: existing?.position,
  }
  emit('upsertObject', next)
  emit('selectObject', next.id)
  showObjectForm.value = false
}

function requestDeleteObject(objectId: string): void {
  const hasRefs =
    props.draft.links.some((l) => l.sourceObjectId === objectId || l.targetObjectId === objectId) ||
    props.draft.businessFilters.some((f) => f.objectTypeId === objectId)
  if (hasRefs) {
    cascadeConfirmObjectId.value = objectId
    return
  }
  emit('deleteObject', { objectId, cascade: false })
}

function confirmCascadeDelete(): void {
  if (!cascadeConfirmObjectId.value) return
  emit('deleteObject', { objectId: cascadeConfirmObjectId.value, cascade: true })
  cascadeConfirmObjectId.value = null
}

// --- Property Form ---
const showPropForm = ref(false)
const editingPropId = ref<string | null>(null)
const propDisplayName = ref('')
const propApiName = ref('')
const propDataType = ref('STRING')
const propDescription = ref('')
const propIsPk = ref(false)
const propIsTitle = ref(false)
const propSynonyms = ref('')
const propEnumText = ref('')

function openNewPropForm(): void {
  editingPropId.value = null
  propDisplayName.value = ''
  propApiName.value = ''
  propDataType.value = 'STRING'
  propDescription.value = ''
  propIsPk.value = false
  propIsTitle.value = false
  propSynonyms.value = ''
  propEnumText.value = ''
  showPropForm.value = true
}

function openEditPropForm(prop: PropertySpec): void {
  editingPropId.value = prop.id
  propDisplayName.value = prop.displayName
  propApiName.value = prop.apiName
  propDataType.value = prop.dataType
  propDescription.value = prop.description
  propIsPk.value = prop.isPrimaryKey
  propIsTitle.value = prop.isTitle
  propSynonyms.value = prop.synonyms.join(', ')
  propEnumText.value = prop.enumDescriptions
    .map((e) => (e.description ? `${e.value}=${e.description}` : e.value))
    .join('\n')
  showPropForm.value = true
}

function submitPropForm(): void {
  if (!selectedObject.value || !propDisplayName.value.trim()) return
  const existing = editingPropId.value
    ? selectedObject.value.properties.find((p) => p.id === editingPropId.value)
    : null
  const enumDescriptions = propEnumText.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const eq = line.indexOf('=')
      if (eq > 0) {
        return { value: line.slice(0, eq).trim(), description: line.slice(eq + 1).trim() }
      }
      return { value: line, description: '' }
    })

  const next: PropertySpec = {
    id: existing?.id ?? uid('prop'),
    displayName: propDisplayName.value.trim(),
    apiName: propApiName.value.trim() || toApiName(propDisplayName.value),
    dataType: propDataType.value.trim() || 'STRING',
    description: propDescription.value.trim(),
    isPrimaryKey: propIsPk.value,
    isTitle: propIsTitle.value,
    synonyms: propSynonyms.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    enumDescriptions,
    binding: existing?.binding ?? null,
  }
  emit('upsertProperty', { objectId: selectedObject.value.id, property: next })
  showPropForm.value = false
}

// --- Link Type Form ---
const showLinkForm = ref(false)
const editingLinkId = ref<string | null>(null)
const linkDisplayName = ref('')
const linkApiName = ref('')
const linkSourceId = ref('')
const linkTargetId = ref('')
const linkDirection = ref<LinkDirection>('directed')
const linkCardinality = ref<LinkCardinality>('1:N')
const linkDescription = ref('')

function openNewLinkForm(): void {
  editingLinkId.value = null
  linkDisplayName.value = ''
  linkApiName.value = ''
  linkSourceId.value = props.draft.objects[0]?.id ?? ''
  linkTargetId.value = props.draft.objects[1]?.id ?? props.draft.objects[0]?.id ?? ''
  linkDirection.value = 'directed'
  linkCardinality.value = '1:N'
  linkDescription.value = ''
  showLinkForm.value = true
  activeTab.value = 'links'
}

function openEditLinkForm(link: LinkTypeSpec): void {
  editingLinkId.value = link.id
  linkDisplayName.value = link.displayName
  linkApiName.value = link.apiName
  linkSourceId.value = link.sourceObjectId
  linkTargetId.value = link.targetObjectId
  linkDirection.value = link.direction
  linkCardinality.value = link.cardinality
  linkDescription.value = link.description
  showLinkForm.value = true
}

function submitLinkForm(): void {
  if (!linkDisplayName.value.trim() || !linkSourceId.value || !linkTargetId.value) return
  const existing = editingLinkId.value
    ? props.draft.links.find((l) => l.id === editingLinkId.value)
    : null
  const next: LinkTypeSpec = {
    id: existing?.id ?? uid('lnk'),
    displayName: linkDisplayName.value.trim(),
    apiName: linkApiName.value.trim() || toApiName(linkDisplayName.value),
    sourceObjectId: linkSourceId.value,
    targetObjectId: linkTargetId.value,
    direction: linkDirection.value,
    cardinality: linkCardinality.value,
    description: linkDescription.value.trim(),
    binding: existing?.binding ?? null,
  }
  emit('upsertLink', next)
  emit('selectLink', next.id)
  showLinkForm.value = false
}

// --- Metric Form ---
const showMetricForm = ref(false)
const editingMetricId = ref<string | null>(null)
const metricDisplayName = ref('')
const metricApiName = ref('')
const metricDescription = ref('')
const metricUnit = ref('')
const metricGranularity = ref('')
const metricSql = ref('')
const metricObjectId = ref('')

function openNewMetricForm(): void {
  editingMetricId.value = null
  metricDisplayName.value = ''
  metricApiName.value = ''
  metricDescription.value = ''
  metricUnit.value = ''
  metricGranularity.value = ''
  metricSql.value = ''
  metricObjectId.value = selectedObject.value?.id ?? ''
  showMetricForm.value = true
}

function openEditMetricForm(metric: MetricSpec): void {
  editingMetricId.value = metric.id
  metricDisplayName.value = metric.displayName
  metricApiName.value = metric.apiName
  metricDescription.value = metric.description
  metricUnit.value = metric.unit
  metricGranularity.value = metric.granularity
  metricSql.value = metric.sqlExpression
  metricObjectId.value = metric.objectTypeId ?? ''
  showMetricForm.value = true
}

function submitMetricForm(): void {
  if (!metricDisplayName.value.trim()) return
  const existing = editingMetricId.value
    ? props.draft.metrics.find((m) => m.id === editingMetricId.value)
    : null
  const next: MetricSpec = {
    id: existing?.id ?? uid('met'),
    displayName: metricDisplayName.value.trim(),
    apiName: metricApiName.value.trim() || toApiName(metricDisplayName.value),
    description: metricDescription.value.trim(),
    unit: metricUnit.value.trim(),
    granularity: metricGranularity.value.trim(),
    sqlExpression: metricSql.value.trim(),
    objectTypeId: metricObjectId.value || null,
    sourceTableFqns: existing?.sourceTableFqns ?? [],
    sourceColumnFqns: existing?.sourceColumnFqns ?? [],
  }
  emit('upsertMetric', next)
  showMetricForm.value = false
}

// --- Business Filter Form ---
const showFilterForm = ref(false)
const editingFilterId = ref<string | null>(null)
const filterDisplayName = ref('')
const filterApiName = ref('')
const filterObjectId = ref('')
const filterDescription = ref('')
const filterWhereSql = ref('')

function openNewFilterForm(): void {
  editingFilterId.value = null
  filterDisplayName.value = ''
  filterApiName.value = ''
  filterObjectId.value = selectedObject.value?.id ?? props.draft.objects[0]?.id ?? ''
  filterDescription.value = ''
  filterWhereSql.value = ''
  showFilterForm.value = true
}

function openEditFilterForm(filter: BusinessFilterSpec): void {
  editingFilterId.value = filter.id
  filterDisplayName.value = filter.displayName
  filterApiName.value = filter.apiName
  filterObjectId.value = filter.objectTypeId
  filterDescription.value = filter.description
  filterWhereSql.value = filter.whereSql
  showFilterForm.value = true
}

function submitFilterForm(): void {
  if (!filterDisplayName.value.trim() || !filterObjectId.value) return
  const existing = editingFilterId.value
    ? props.draft.businessFilters.find((f) => f.id === editingFilterId.value)
    : null
  const next: BusinessFilterSpec = {
    id: existing?.id ?? uid('flt'),
    displayName: filterDisplayName.value.trim(),
    apiName: filterApiName.value.trim() || toApiName(filterDisplayName.value),
    objectTypeId: filterObjectId.value,
    description: filterDescription.value.trim(),
    whereSql: filterWhereSql.value.trim(),
    sourceTableFqns: existing?.sourceTableFqns ?? [],
    sourceColumnFqns: existing?.sourceColumnFqns ?? [],
  }
  emit('upsertFilter', next)
  showFilterForm.value = false
}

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

defineExpose({
  openNewObjectForm,
  openNewLinkForm,
})
</script>

<template>
  <section class="structured-panel panel" aria-label="Structured ontology editors">
    <!-- Level 1: Canvas | Tables view switch -->
    <div v-if="showViewToggle" class="view-switch-bar">
      <div
        class="panel-view-switch"
        role="group"
        aria-label="Canvas and Tables view switch"
      >
        <button
          type="button"
          class="view-switch-btn"
          :class="{ 'is-active': viewMode === 'canvas' }"
          :aria-pressed="viewMode === 'canvas'"
          @click="emit('switchView', 'canvas')"
        >
          <Network :size="13" />
          Canvas
        </button>
        <span class="view-switch-sep" aria-hidden="true">|</span>
        <button
          type="button"
          class="view-switch-btn"
          :class="{ 'is-active': viewMode === 'table' }"
          :aria-pressed="viewMode === 'table'"
          @click="emit('switchView', 'table')"
        >
          <Table2 :size="13" />
          Tables
        </button>
      </div>
    </div>

    <!-- Level 2: Models vs Bindings -->
    <div class="section-tabs" role="tablist" aria-label="Editor sections">
      <button
        type="button"
        role="tab"
        class="section-tab"
        :class="{ 'is-active': activeSection === 'models' }"
        :aria-selected="activeSection === 'models'"
        @click="selectSection('models')"
      >
        <Layers :size="14" />
        Models
      </button>
      <button
        type="button"
        role="tab"
        class="section-tab"
        :class="{ 'is-active': activeSection === 'bindings' }"
        :aria-selected="activeSection === 'bindings'"
        @click="selectSection('bindings')"
      >
        <Database :size="14" />
        Bindings
        <span
          v-if="driftReport && driftReport.totalErrors > 0"
          class="drift-count-pill"
        >
          {{ driftReport.totalErrors }}
        </span>
      </button>
      <button
        v-if="closable"
        type="button"
        class="editor-close-btn"
        title="Close detail panel"
        aria-label="Close detail panel"
        @click="emit('close')"
      >
        <X :size="14" />
      </button>
    </div>

    <template v-if="activeSection === 'models'">
      <div class="editor-tabs" role="tablist" aria-label="Model editors">
        <button
          type="button"
          role="tab"
          class="editor-tab"
          :class="{ 'is-active': activeTab === 'objects' }"
          :aria-selected="activeTab === 'objects'"
          @click="activeTab = 'objects'"
        >
          <Boxes :size="14" />
          Objects &amp; Properties
          <span class="tab-count">{{ draft.objects.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="editor-tab"
          :class="{ 'is-active': activeTab === 'links' }"
          :aria-selected="activeTab === 'links'"
          @click="activeTab = 'links'"
        >
          <Link2 :size="14" />
          Links
          <span class="tab-count">{{ draft.links.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="editor-tab"
          :class="{ 'is-active': activeTab === 'metrics' }"
          :aria-selected="activeTab === 'metrics'"
          @click="activeTab = 'metrics'"
        >
          <Gauge :size="14" />
          Metrics &amp; Filters
          <span class="tab-count">{{ draft.metrics.length + draft.businessFilters.length }}</span>
        </button>
      </div>

      <div class="editor-body">
      <!-- TAB 1: OBJECTS & PROPERTIES -->
      <template v-if="activeTab === 'objects'">
        <div class="section-bar">
          <h3>Object Types</h3>
          <button type="button" class="mini-primary" @click="openNewObjectForm">
            <Plus :size="13" />
            Add Object Type
          </button>
        </div>

        <div v-if="cascadeConfirmObjectId" class="cascade-warn" role="alert">
          <AlertCircle :size="15" />
          <span>
            Object "{{ objectNameById(cascadeConfirmObjectId) }}" is referenced by Links or Business
            Filters. Delete it and remove all dependent items?
          </span>
          <button type="button" class="btn-danger-sm" @click="confirmCascadeDelete">
            Cascade Delete
          </button>
          <button type="button" class="btn-ghost-sm" @click="cascadeConfirmObjectId = null">
            Cancel
          </button>
        </div>

        <form v-if="showObjectForm" class="inline-form" @submit.prevent="submitObjectForm">
          <div class="form-row-2">
            <label class="field">
              <span>Display Name *</span>
              <input v-model="objDisplayName" required placeholder="e.g. Loan Contract" />
            </label>
            <label class="field">
              <span>API Name</span>
              <input v-model="objApiName" placeholder="loan_contract" />
            </label>
          </div>
          <label class="field">
            <span>Description</span>
            <input v-model="objDescription" placeholder="Business definition of this entity" />
          </label>
          <label class="field">
            <span>Synonyms (comma-separated)</span>
            <input v-model="objSynonyms" placeholder="Loan, Credit Facility, Borrowing" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn-ghost-sm" @click="showObjectForm = false">
              <X :size="13" /> Cancel
            </button>
            <button type="submit" class="mini-primary" :disabled="saving">
              <Save :size="13" /> {{ editingObjectId ? 'Update Object' : 'Create Object' }}
            </button>
          </div>
        </form>

        <div class="entity-pills">
          <div
            v-for="obj in draft.objects"
            :key="obj.id"
            class="entity-pill"
            :class="{
              'is-bound': isObjectBound(obj),
              'is-unbound': !isObjectBound(obj),
              'is-selected': selectedObject?.id === obj.id,
            }"
            @click="emit('selectObject', obj.id)"
          >
            <div>
              <strong class="entity-pill__title">
                <span
                  class="bind-dot"
                  :class="isObjectBound(obj) ? 'bind-dot--bound' : 'bind-dot--unbound'"
                  :title="isObjectBound(obj) ? 'Bound to physical table' : 'Unbound (no physical table)'"
                />
                {{ obj.displayName }}
              </strong>
              <code>{{ obj.apiName }}</code>
            </div>
            <div class="row-actions">
              <button
                type="button"
                class="icon-btn"
                title="Edit Object Type"
                @click.stop="openEditObjectForm(obj)"
              >
                <Pencil :size="13" />
              </button>
              <button
                type="button"
                class="icon-btn icon-btn--danger"
                title="Delete Object Type"
                @click.stop="requestDeleteObject(obj.id)"
              >
                <Trash2 :size="13" />
              </button>
            </div>
          </div>
          <p v-if="draft.objects.length === 0" class="empty-hint">
            No Object Types yet. Add one above to start modeling.
          </p>
        </div>

        <!-- Properties of selected Object -->
        <template v-if="selectedObject">
          <div class="section-bar section-bar--sub">
            <h4>Properties of {{ selectedObject.displayName }}</h4>
            <button type="button" class="mini-secondary" @click="openNewPropForm">
              <Plus :size="13" />
              Add Property
            </button>
          </div>

          <form v-if="showPropForm" class="inline-form" @submit.prevent="submitPropForm">
            <div class="form-row-3">
              <label class="field">
                <span>Display Name *</span>
                <input v-model="propDisplayName" required placeholder="Loan Status" />
              </label>
              <label class="field">
                <span>API Name</span>
                <input v-model="propApiName" placeholder="loan_status" />
              </label>
              <label class="field">
                <span>Data Type</span>
                <select v-model="propDataType">
                  <option value="STRING">STRING</option>
                  <option value="INTEGER">INTEGER</option>
                  <option value="DECIMAL">DECIMAL</option>
                  <option value="BOOLEAN">BOOLEAN</option>
                  <option value="DATE">DATE</option>
                  <option value="TIMESTAMP">TIMESTAMP</option>
                  <option value="ENUM">ENUM</option>
                </select>
              </label>
            </div>
            <div class="check-row">
              <label class="check-label">
                <input v-model="propIsPk" type="checkbox" /> Primary Key (PK)
              </label>
              <label class="check-label">
                <input v-model="propIsTitle" type="checkbox" /> Display Title Property
              </label>
            </div>
            <div class="form-row-2">
              <label class="field">
                <span>Description</span>
                <input v-model="propDescription" placeholder="Business meaning" />
              </label>
              <label class="field">
                <span>Synonyms (comma-separated)</span>
                <input v-model="propSynonyms" placeholder="status, state" />
              </label>
            </div>
            <label class="field">
              <span>Enum Value Descriptions (one per line: VALUE=Description)</span>
              <textarea
                v-model="propEnumText"
                rows="2"
                placeholder="ACTIVE=Loan is currently accruing interest&#10;DELINQUENT=Overdue past grace period"
              ></textarea>
            </label>
            <div class="form-actions">
              <button type="button" class="btn-ghost-sm" @click="showPropForm = false">
                Cancel
              </button>
              <button type="submit" class="mini-primary" :disabled="saving">
                <Save :size="13" /> {{ editingPropId ? 'Update Property' : 'Save Property' }}
              </button>
            </div>
          </form>

          <table v-if="selectedObject.properties.length > 0" class="data-table">
            <thead>
              <tr>
                <th>Property</th>
                <th>Type</th>
                <th>Role &amp; Enums</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="prop in selectedObject.properties" :key="prop.id">
                <td>
                  <div class="cell-title">{{ prop.displayName }}</div>
                  <code class="cell-code">{{ prop.apiName }}</code>
                  <div v-if="prop.synonyms.length" class="cell-sub">
                    Synonyms: {{ prop.synonyms.join(', ') }}
                  </div>
                </td>
                <td>
                  <code class="cell-code">{{ prop.dataType }}</code>
                </td>
                <td>
                  <div class="badge-row">
                    <span v-if="prop.isPrimaryKey" class="badge badge--pk">
                      <KeyRound :size="10" /> PK
                    </span>
                    <span v-if="prop.isTitle" class="badge badge--title">Title</span>
                    <span
                      v-for="ev in prop.enumDescriptions.slice(0, 3)"
                      :key="ev.value"
                      class="badge badge--enum"
                      :title="ev.description"
                    >
                      {{ ev.value }}
                    </span>
                  </div>
                </td>
                <td class="col-actions">
                  <button type="button" class="icon-btn" @click="openEditPropForm(prop)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    type="button"
                    class="icon-btn icon-btn--danger"
                    @click="emit('deleteProperty', { objectId: selectedObject.id, propertyId: prop.id })"
                  >
                    <Trash2 :size="13" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-else class="empty-hint">No properties on {{ selectedObject.displayName }} yet.</p>
        </template>
      </template>

      <!-- TAB 2: LINKS -->
      <template v-else-if="activeTab === 'links'">
        <div class="section-bar">
          <h3>Link Types</h3>
          <button
            type="button"
            class="mini-primary"
            :disabled="draft.objects.length === 0"
            @click="openNewLinkForm"
          >
            <Plus :size="13" />
            Add Link Type
          </button>
        </div>

        <form v-if="showLinkForm" class="inline-form" @submit.prevent="submitLinkForm">
          <div class="form-row-2">
            <label class="field">
              <span>Display Name *</span>
              <input v-model="linkDisplayName" required placeholder="e.g. borrowed_by" />
            </label>
            <label class="field">
              <span>API Name</span>
              <input v-model="linkApiName" placeholder="borrowed_by" />
            </label>
          </div>
          <div class="form-row-2">
            <label class="field">
              <span>Source Object *</span>
              <select v-model="linkSourceId" required>
                <option v-for="o in draft.objects" :key="o.id" :value="o.id">
                  {{ o.displayName }}
                </option>
              </select>
            </label>
            <label class="field">
              <span>Target Object *</span>
              <select v-model="linkTargetId" required>
                <option v-for="o in draft.objects" :key="o.id" :value="o.id">
                  {{ o.displayName }}
                </option>
              </select>
            </label>
          </div>
          <div class="form-row-2">
            <label class="field">
              <span>Cardinality</span>
              <select v-model="linkCardinality">
                <option value="1:1">1:1</option>
                <option value="1:N">1:N</option>
                <option value="M:N">M:N</option>
              </select>
            </label>
            <label class="field">
              <span>Directionality</span>
              <select v-model="linkDirection">
                <option value="directed">Directed (Source → Target)</option>
                <option value="bidirectional">Bidirectional (↔)</option>
              </select>
            </label>
          </div>
          <label class="field">
            <span>Semantic Description</span>
            <input v-model="linkDescription" placeholder="Describe the business relationship" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn-ghost-sm" @click="showLinkForm = false">Cancel</button>
            <button type="submit" class="mini-primary" :disabled="saving">
              <Save :size="13" /> {{ editingLinkId ? 'Update Link' : 'Create Link' }}
            </button>
          </div>
        </form>

        <table v-if="draft.links.length > 0" class="data-table">
          <thead>
            <tr>
              <th>Relationship</th>
              <th>Endpoints</th>
              <th>Cardinality</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="link in draft.links"
              :key="link.id"
              :class="{ 'is-selected-row': selectedLinkId === link.id }"
              @click="emit('selectLink', link.id)"
            >
              <td>
                <div class="cell-title cell-title--with-dot">
                  <span
                    class="bind-dot"
                    :class="isLinkBound(link) ? 'bind-dot--bound' : 'bind-dot--unbound'"
                    :title="isLinkBound(link) ? 'Bound link' : 'Unbound link (missing join binding)'"
                  />
                  {{ link.displayName }}
                </div>
                <code class="cell-code">{{ link.apiName }}</code>
              </td>
              <td>
                {{ objectNameById(link.sourceObjectId) }}
                {{ link.direction === 'bidirectional' ? '↔' : '→' }}
                {{ objectNameById(link.targetObjectId) }}
              </td>
              <td>
                <span class="badge badge--title">{{ link.cardinality }}</span>
              </td>
              <td class="col-actions">
                <button type="button" class="icon-btn" @click.stop="openEditLinkForm(link)">
                  <Pencil :size="13" />
                </button>
                <button
                  type="button"
                  class="icon-btn icon-btn--danger"
                  @click.stop="emit('deleteLink', link.id)"
                >
                  <Trash2 :size="13" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="empty-hint">
          No Link Types yet. Connect Object Types with 1:1, 1:N, or M:N relationships.
        </p>
      </template>

      <!-- TAB 3: METRICS & BUSINESS FILTERS -->
      <template v-else>
        <div class="section-bar">
          <h3><Gauge :size="14" /> Metrics</h3>
          <button type="button" class="mini-primary" @click="openNewMetricForm">
            <Plus :size="13" />
            Add Metric
          </button>
        </div>

        <form v-if="showMetricForm" class="inline-form" @submit.prevent="submitMetricForm">
          <div class="form-row-2">
            <label class="field">
              <span>Metric Name *</span>
              <input v-model="metricDisplayName" required placeholder="Delinquency Rate" />
            </label>
            <label class="field">
              <span>API Name</span>
              <input v-model="metricApiName" placeholder="delinquency_rate" />
            </label>
          </div>
          <div class="form-row-3">
            <label class="field">
              <span>Unit</span>
              <input v-model="metricUnit" placeholder="%, USD, count" />
            </label>
            <label class="field">
              <span>Granularity</span>
              <input v-model="metricGranularity" placeholder="month, day, loan" />
            </label>
            <label class="field">
              <span>Anchor Object</span>
              <select v-model="metricObjectId">
                <option value="">None</option>
                <option v-for="o in draft.objects" :key="o.id" :value="o.id">
                  {{ o.displayName }}
                </option>
              </select>
            </label>
          </div>
          <label class="field">
            <span>Business Definition</span>
            <input v-model="metricDescription" placeholder="Ratio of overdue loans over total active loans" />
          </label>
          <label class="field">
            <span>SQL Formula</span>
            <textarea
              v-model="metricSql"
              rows="2"
              placeholder="SUM(CASE WHEN overdue_days > 30 THEN principal_amount ELSE 0 END) / NULLIF(SUM(principal_amount), 0)"
            ></textarea>
          </label>
          <div class="form-actions">
            <button type="button" class="btn-ghost-sm" @click="showMetricForm = false">Cancel</button>
            <button type="submit" class="mini-primary" :disabled="saving">
              <Save :size="13" /> Save Metric
            </button>
          </div>
        </form>

        <table v-if="draft.metrics.length > 0" class="data-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Unit / Grain</th>
              <th>Formula</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in draft.metrics" :key="m.id">
              <td>
                <div class="cell-title">{{ m.displayName }}</div>
                <code class="cell-code">{{ m.apiName }}</code>
              </td>
              <td>{{ m.unit || '—' }} / {{ m.granularity || '—' }}</td>
              <td><code class="cell-sql">{{ m.sqlExpression || '—' }}</code></td>
              <td class="col-actions">
                <button type="button" class="icon-btn" @click="openEditMetricForm(m)">
                  <Pencil :size="13" />
                </button>
                <button
                  type="button"
                  class="icon-btn icon-btn--danger"
                  @click="emit('deleteMetric', m.id)"
                >
                  <Trash2 :size="13" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="empty-hint">No Metrics defined yet.</p>

        <div class="section-bar section-bar--sub">
          <h3><Filter :size="14" /> Business Filters</h3>
          <button
            type="button"
            class="mini-secondary"
            :disabled="draft.objects.length === 0"
            @click="openNewFilterForm"
          >
            <Plus :size="13" />
            Add Filter
          </button>
        </div>

        <form v-if="showFilterForm" class="inline-form" @submit.prevent="submitFilterForm">
          <div class="form-row-3">
            <label class="field">
              <span>Filter Name *</span>
              <input v-model="filterDisplayName" required placeholder="Overdue Loans" />
            </label>
            <label class="field">
              <span>API Name</span>
              <input v-model="filterApiName" placeholder="overdue_loans" />
            </label>
            <label class="field">
              <span>Attached Object *</span>
              <select v-model="filterObjectId" required>
                <option v-for="o in draft.objects" :key="o.id" :value="o.id">
                  {{ o.displayName }}
                </option>
              </select>
            </label>
          </div>
          <label class="field">
            <span>Description</span>
            <input v-model="filterDescription" placeholder="Loans past 30 days overdue" />
          </label>
          <label class="field">
            <span>WHERE Predicate Logic</span>
            <input v-model="filterWhereSql" placeholder="loan_status = 'DELINQUENT' AND overdue_days > 30" />
          </label>
          <div class="form-actions">
            <button type="button" class="btn-ghost-sm" @click="showFilterForm = false">Cancel</button>
            <button type="submit" class="mini-primary" :disabled="saving">
              <Save :size="13" /> Save Filter
            </button>
          </div>
        </form>

        <table v-if="draft.businessFilters.length > 0" class="data-table">
          <thead>
            <tr>
              <th>Filter</th>
              <th>Object</th>
              <th>WHERE Predicate</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="flt in draft.businessFilters" :key="flt.id">
              <td>
                <div class="cell-title">{{ flt.displayName }}</div>
                <code class="cell-code">{{ flt.apiName }}</code>
              </td>
              <td>{{ objectNameById(flt.objectTypeId) }}</td>
              <td><code class="cell-sql">{{ flt.whereSql || '—' }}</code></td>
              <td class="col-actions">
                <button type="button" class="icon-btn" @click="openEditFilterForm(flt)">
                  <Pencil :size="13" />
                </button>
                <button
                  type="button"
                  class="icon-btn icon-btn--danger"
                  @click="emit('deleteFilter', flt.id)"
                >
                  <Trash2 :size="13" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="empty-hint">No Business Filters defined yet.</p>
      </template>
      </div>
    </template>

    <BindingEditorPanel
      v-else
      embedded
      :selected-tables="selectedTables"
      :draft="draft"
      :drift-report="driftReport"
      :drift-loading="driftLoading"
      :saving="saving"
      :selected-object-id="selectedObjectId"
      :selected-link-id="selectedLinkId"
      @open-catalog-picker="emit('openCatalogPicker')"
      @check-drift="emit('checkDrift')"
      @save-draft="emit('saveDraft', $event)"
    />
  </section>
</template>

<style scoped>
.structured-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.view-switch-bar {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  flex-shrink: 0;
}

.panel-view-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 5px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: var(--shadow-xs);
}

.section-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  flex-shrink: 0;
}

.view-switch-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.view-switch-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.view-switch-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 700;
}

.view-switch-sep {
  color: var(--border-strong);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  user-select: none;
  padding: 0 2px;
}

.section-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 12px;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}

.section-tab:hover {
  color: var(--text);
}

.section-tab.is-active {
  color: var(--accent-strong);
  border-bottom-color: var(--accent);
}

.drift-count-pill {
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: var(--danger);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
}

.editor-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  flex-shrink: 0;
}

.editor-close-btn {
  margin-left: auto;
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.editor-close-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.editor-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}

.editor-tab.is-active {
  background: var(--surface);
  color: var(--accent-strong);
  border-color: var(--border-strong);
  box-shadow: var(--shadow-xs);
}

.tab-count {
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  font-size: 10.5px;
}

.editor-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-bar h3,
.section-bar h4 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
}

.section-bar--sub {
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}

.mini-primary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
  font-size: 11.5px;
  font-weight: 650;
}

.mini-secondary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.btn-ghost-sm {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 600;
}

.btn-danger-sm {
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: 7px;
  background: var(--danger);
  color: #fff;
  font-size: 11.5px;
  font-weight: 650;
}

.cascade-warn {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--danger-soft);
  border: 1px solid #fecaca;
  color: var(--danger);
  font-size: 12px;
}

.inline-form {
  padding: 10px 12px;
  border: 1px solid #c7d2fe;
  border-radius: 10px;
  background: #f8faff;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.form-row-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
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
.field textarea {
  padding: 6px 9px;
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  background: #fff;
  font-size: 12px;
}

.check-row {
  display: flex;
  gap: 16px;
}

.check-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.entity-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.entity-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--surface);
  cursor: pointer;
}

.entity-pill.is-bound {
  border-color: #5eead4;
  background: #f0fdfa;
}

.entity-pill.is-unbound {
  border-style: dashed;
  border-color: #fcd34d;
  background: #fffbeb;
}

.entity-pill.is-selected {
  border-style: solid;
  border-color: var(--accent);
  background: var(--accent-soft);
}

.entity-pill__title,
.cell-title--with-dot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.bind-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.bind-dot--bound {
  background: #0d9488;
}

.bind-dot--unbound {
  background: #f59e0b;
}

.entity-pill strong {
  display: block;
  font-size: 12.5px;
}

.entity-pill code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
}

.row-actions {
  display: inline-flex;
  gap: 2px;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}

.data-table th {
  padding: 7px 9px;
  text-align: left;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.data-table td {
  padding: 7px 9px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}

.data-table tr.is-selected-row {
  background: var(--accent-soft);
}

.cell-title {
  font-weight: 650;
  color: var(--text);
}

.cell-code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
}

.cell-sql {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--accent-strong);
  word-break: break-word;
}

.cell-sub {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--text-subtle);
}

.badge-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 10.5px;
  font-weight: 650;
}

.badge--pk {
  background: #fef3c7;
  color: #b45309;
}

.badge--title {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.badge--enum {
  background: var(--surface-muted);
  color: var(--text-secondary);
  font-family: var(--font-mono);
}

.col-actions {
  white-space: nowrap;
  text-align: right;
}

.icon-btn {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
}

.icon-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.icon-btn--danger:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

.empty-hint {
  font-size: 12px;
  color: var(--text-subtle);
  padding: 6px 2px;
}
</style>
