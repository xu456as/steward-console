<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Database,
  History,
  KeyRound,
  Link2,
  Loader2,
  Network,
  Pencil,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-vue-next'
import ModelingCanvas from '@/components/ontology/ModelingCanvas.vue'
import type { OntologyDraft, OntologyVersionRecord } from '@shared'

const props = defineProps<{
  draft: OntologyDraft
  versions: OntologyVersionRecord[]
  loading: boolean
  syncingVersionId?: string | null
}>()

const emit = defineEmits<{
  openDraft: []
  syncVersion: [versionId: string]
  rollbackVersion: [versionId: string]
}>()

const selectedVersionId = ref<string | null>(null)
const selectedObjectId = ref<string | null>(null)
const selectedLinkId = ref<string | null>(null)

const selectedVersion = computed<OntologyVersionRecord | null>(() => {
  if (props.versions.length === 0) return null
  if (selectedVersionId.value) {
    const found = props.versions.find((v) => v.id === selectedVersionId.value)
    if (found) return found
  }
  return props.versions.find((v) => v.isActive) ?? props.versions[0] ?? null
})

const selectedObject = computed(() => {
  if (!selectedVersion.value || !selectedObjectId.value) return null
  return selectedVersion.value.snapshot.objects.find((o) => o.id === selectedObjectId.value) ?? null
})

const selectedLink = computed(() => {
  if (!selectedVersion.value || !selectedLinkId.value) return null
  return selectedVersion.value.snapshot.links.find((l) => l.id === selectedLinkId.value) ?? null
})

const selectedObjectMetrics = computed(() => {
  if (!selectedVersion.value || !selectedObject.value) return []
  return selectedVersion.value.snapshot.metrics.filter(
    (m) => m.objectTypeId === selectedObject.value?.id,
  )
})

const selectedObjectFilters = computed(() => {
  if (!selectedVersion.value || !selectedObject.value) return []
  return selectedVersion.value.snapshot.businessFilters.filter(
    (f) => f.objectTypeId === selectedObject.value?.id,
  )
})

function objectNameById(id: string): string {
  return selectedVersion.value?.snapshot.objects.find((o) => o.id === id)?.displayName ?? id
}

function selectVersion(versionId: string): void {
  selectedVersionId.value = versionId
  selectedObjectId.value = null
  selectedLinkId.value = null
}

function handleSelectCanvasObject(objectId: string): void {
  selectedObjectId.value = objectId
  selectedLinkId.value = null
}

function handleSelectCanvasLink(linkId: string): void {
  selectedLinkId.value = linkId
  selectedObjectId.value = null
}

function clearCanvasSelection(): void {
  selectedObjectId.value = null
  selectedLinkId.value = null
}

watch(
  () => props.versions,
  (list) => {
    if (list.length === 0) {
      selectedVersionId.value = null
      clearCanvasSelection()
      return
    }
    if (!selectedVersionId.value || !list.some((v) => v.id === selectedVersionId.value)) {
      selectedVersionId.value = (list.find((v) => v.isActive) ?? list[0]).id
      clearCanvasSelection()
    }
  },
  { immediate: true },
)
</script>

<template>
  <section class="versions-panel panel" aria-label="Version history and snapshot details">
    <div class="versions-grid">
      <!-- Left: Sealed Version History -->
      <div class="history-col">
        <header class="col-head">
          <h3><History :size="14" /> Sealed Version Snapshots ({{ versions.length }})</h3>
        </header>

        <div class="history-list">
          <!-- Working Draft entry to jump back to Draft & Top-down refine -->
          <article class="ver-card ver-card--draft" @click="emit('openDraft')">
            <div class="ver-card__top">
              <div class="ver-badges">
                <strong>Current Draft</strong>
                <span class="pill pill--draft">Working Copy</span>
              </div>
              <span class="draft-link">
                Edit <ArrowRight :size="12" />
              </span>
            </div>
            <p class="ver-counts">
              {{ draft.objects.length }} objects · {{ draft.links.length }} links ·
              {{ draft.metrics.length }} metrics · {{ draft.businessFilters.length }} filters
            </p>
          </article>

          <p v-if="versions.length === 0" class="empty-hint">
            No versions published yet. Publish a version to freeze a snapshot.
          </p>

          <article
            v-for="ver in versions"
            :key="ver.id"
            class="ver-card"
            :class="{
              'is-active': ver.isActive,
              'is-selected': selectedVersion?.id === ver.id,
            }"
            @click="selectVersion(ver.id)"
          >
            <div class="ver-card__top">
              <div class="ver-badges">
                <strong>v{{ ver.versionNumber }}</strong>
                <span v-if="ver.isActive" class="pill pill--active">Active</span>
                <span class="pill" :class="`pill--${ver.syncStatus.toLowerCase()}`">
                  {{ ver.syncStatus }}
                </span>
              </div>
              <span class="ver-meta">{{ ver.operatorName }}</span>
            </div>

            <p v-if="ver.releaseNotes" class="ver-notes">{{ ver.releaseNotes }}</p>
            <p class="ver-counts">
              {{ ver.snapshot.objects.length }} objects · {{ ver.snapshot.links.length }} links ·
              {{ ver.snapshot.metrics.length }} metrics · {{ ver.snapshot.businessFilters.length }}
              filters
            </p>

            <p
              v-if="ver.syncStatus === 'IN_REVIEW' && ver.syncDetails?.pendingApprovalItems.length"
              class="review-note"
            >
              <Clock :size="12" /> Pending OpenMetadata reviewer approval:
              {{ ver.syncDetails.pendingApprovalItems.join(', ') }}
            </p>

            <p v-if="ver.syncStatus === 'SYNC_FAILED' && ver.syncDetails?.errorMessage" class="err-note">
              <AlertCircle :size="12" /> {{ ver.syncDetails.errorMessage }}
            </p>

            <div class="ver-actions">
              <button
                v-if="ver.isActive && ver.syncStatus !== 'SYNCED'"
                type="button"
                class="mini-btn mini-btn--primary"
                :disabled="syncingVersionId === ver.id"
                @click.stop="emit('syncVersion', ver.id)"
              >
                <Loader2 v-if="syncingVersionId === ver.id" :size="11" class="spin" />
                <UploadCloud v-else :size="11" />
                {{ ver.syncStatus === 'SYNC_FAILED' ? 'Retry Sync' : 'Sync to OpenMetadata' }}
              </button>

              <button
                v-if="!ver.isActive"
                type="button"
                class="mini-btn"
                :disabled="syncingVersionId === ver.id"
                @click.stop="emit('rollbackVersion', ver.id)"
              >
                <Loader2 v-if="syncingVersionId === ver.id" :size="11" class="spin" />
                <RotateCcw v-else :size="11" />
                Rollback to v{{ ver.versionNumber }}
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- Right: Version Canvas Snapshot -->
      <div class="detail-col">
        <header class="col-head detail-head">
          <h3>
            <Network :size="14" />
            {{ selectedVersion ? `v${selectedVersion.versionNumber} Canvas` : 'Canvas Snapshot' }}
          </h3>

          <div class="detail-head__right">
            <div v-if="selectedVersion" class="snapshot-meta">
              <span>{{ selectedVersion.snapshot.objects.length }} objects</span>
              <span>·</span>
              <span>{{ selectedVersion.snapshot.links.length }} links</span>
            </div>
            <button
              type="button"
              class="open-draft-btn"
              @click="emit('openDraft')"
            >
              <Pencil :size="12" />
              Continue in Draft
            </button>
          </div>
        </header>

        <div
          class="version-canvas-wrap"
          :class="{ 'has-inspector': Boolean(selectedObject || selectedLink) }"
        >
          <div v-if="!selectedVersion" class="empty-hint">
            No version snapshot available yet.
          </div>

          <template v-else>
            <div class="version-canvas-pane">
              <ModelingCanvas
                :draft="selectedVersion.snapshot"
                :selected-object-id="selectedObjectId"
                :selected-link-id="selectedLinkId"
                readonly
                @select-object="handleSelectCanvasObject"
                @select-link="handleSelectCanvasLink"
                @clear-selection="clearCanvasSelection"
              />
            </div>

            <!-- Read-only Snapshot Node / Link Detail Inspector -->
            <aside v-if="selectedObject" class="snapshot-inspector" aria-label="Snapshot object details">
              <header class="inspector-head">
                <div>
                  <h4>{{ selectedObject.displayName }}</h4>
                  <code>{{ selectedObject.apiName }}</code>
                </div>
                <button
                  type="button"
                  class="inspector-close"
                  title="Close details"
                  aria-label="Close details"
                  @click="clearCanvasSelection"
                >
                  <X :size="14" />
                </button>
              </header>

              <div class="inspector-body">
                <p v-if="selectedObject.description" class="inspector-desc">
                  {{ selectedObject.description }}
                </p>

                <div v-if="selectedObject.binding?.primaryTableFqn" class="inspector-binding">
                  <Database :size="12" />
                  <code :title="selectedObject.binding.primaryTableFqn">
                    {{ selectedObject.binding.primaryTableFqn }}
                  </code>
                </div>

                <div class="inspector-section">
                  <h5>Properties ({{ selectedObject.properties.length }})</h5>
                  <table v-if="selectedObject.properties.length > 0" class="snap-table">
                    <thead>
                      <tr>
                        <th>Property</th>
                        <th>Type</th>
                        <th>Role</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="prop in selectedObject.properties" :key="prop.id">
                        <td>
                          <div class="snap-prop-name">{{ prop.displayName }}</div>
                          <code class="snap-code">{{ prop.apiName }}</code>
                        </td>
                        <td><code class="snap-code">{{ prop.dataType }}</code></td>
                        <td>
                          <div class="badge-row">
                            <span v-if="prop.isPrimaryKey" class="badge badge--pk">
                              <KeyRound :size="10" /> PK
                            </span>
                            <span v-if="prop.isTitle" class="badge badge--title">Title</span>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <p v-else class="empty-hint">No properties in this snapshot.</p>
                </div>

                <div v-if="selectedObjectMetrics.length > 0" class="inspector-section">
                  <h5>Metrics ({{ selectedObjectMetrics.length }})</h5>
                  <div v-for="m in selectedObjectMetrics" :key="m.id" class="snap-item">
                    <strong>{{ m.displayName }}</strong>
                    <code v-if="m.sqlExpression" class="snap-code">{{ m.sqlExpression }}</code>
                  </div>
                </div>

                <div v-if="selectedObjectFilters.length > 0" class="inspector-section">
                  <h5>Business Filters ({{ selectedObjectFilters.length }})</h5>
                  <div v-for="f in selectedObjectFilters" :key="f.id" class="snap-item">
                    <strong>{{ f.displayName }}</strong>
                    <code v-if="f.whereSql" class="snap-code">{{ f.whereSql }}</code>
                  </div>
                </div>
              </div>
            </aside>

            <aside v-else-if="selectedLink" class="snapshot-inspector" aria-label="Snapshot link details">
              <header class="inspector-head">
                <div>
                  <h4><Link2 :size="13" /> {{ selectedLink.displayName }}</h4>
                  <code>{{ selectedLink.apiName }}</code>
                </div>
                <button
                  type="button"
                  class="inspector-close"
                  title="Close details"
                  aria-label="Close details"
                  @click="clearCanvasSelection"
                >
                  <X :size="14" />
                </button>
              </header>

              <div class="inspector-body">
                <div class="snap-item">
                  <strong>Endpoints</strong>
                  <span>
                    {{ objectNameById(selectedLink.sourceObjectId) }}
                    {{ selectedLink.direction === 'bidirectional' ? '↔' : '→' }}
                    {{ objectNameById(selectedLink.targetObjectId) }}
                    ({{ selectedLink.cardinality }})
                  </span>
                </div>
                <p v-if="selectedLink.description" class="inspector-desc">
                  {{ selectedLink.description }}
                </p>
                <div v-if="selectedLink.binding" class="snap-item">
                  <strong>Binding Mode</strong>
                  <code class="snap-code">{{ selectedLink.binding.mode }}</code>
                  <code v-if="selectedLink.binding.bridgeTableFqn" class="snap-code">
                    {{ selectedLink.binding.bridgeTableFqn }}
                  </code>
                </div>
              </div>
            </aside>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.versions-panel {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
}

.versions-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
}

.history-col {
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.detail-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.col-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
  flex-shrink: 0;
}

.col-head h3 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
}

.detail-head__right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.snapshot-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-muted);
  font-weight: 600;
}

.open-draft-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid #a5b4fc;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.open-draft-btn:hover {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.version-canvas-wrap {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr;
  overflow: hidden;
}

.version-canvas-wrap.has-inspector {
  grid-template-columns: minmax(0, 1fr) 340px;
}

.version-canvas-pane {
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.snapshot-inspector {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 1px solid var(--border);
  background: var(--surface);
  overflow: hidden;
}

.inspector-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
}

.inspector-head h4 {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text);
}

.inspector-head code {
  display: block;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
}

.inspector-close {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.inspector-close:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.inspector-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.inspector-desc {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.45;
}

.inspector-binding {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #f0f9ff;
  border: 1px solid #e0f2fe;
  color: #0369a1;
  font-size: 11px;
  overflow: hidden;
}

.inspector-binding code {
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspector-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.inspector-section h5 {
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.snap-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11.5px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}

.snap-table th {
  padding: 6px 8px;
  text-align: left;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-size: 10px;
  text-transform: uppercase;
  color: var(--text-muted);
}

.snap-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}

.snap-prop-name {
  font-weight: 650;
  color: var(--text);
}

.snap-code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  word-break: break-word;
}

.snap-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-soft);
  font-size: 12px;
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
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 10px;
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

.history-list {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ver-card {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.ver-card:hover {
  border-color: #a5b4fc;
}

.ver-card.is-selected {
  border-color: var(--accent);
  background: #f8faff;
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.ver-card--draft {
  border-style: dashed;
  border-color: #a5b4fc;
  background: #fafaff;
}

.ver-card--draft:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.draft-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--accent-strong);
}

.pill--draft {
  background: #eef2ff;
  color: #4338ca;
}

.ver-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ver-badges {
  display: flex;
  align-items: center;
  gap: 5px;
}

.ver-meta {
  font-size: 11px;
  color: var(--text-muted);
}

.ver-notes {
  font-size: 12px;
  color: var(--text-secondary);
}

.ver-counts {
  font-size: 11px;
  color: var(--text-muted);
}

.review-note {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 6px;
  background: #fffbeb;
  color: #92400e;
  font-size: 11px;
}

.err-note {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 6px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 11px;
}

.ver-actions {
  display: flex;
  gap: 6px;
  margin-top: 3px;
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  background: #fff;
  font-size: 11px;
  font-weight: 600;
}

.mini-btn--primary {
  border: none;
  background: var(--accent);
  color: #fff;
}

.pill {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
  background: var(--surface-muted);
}

.pill--active {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.pill--synced {
  background: var(--success-soft);
  color: var(--success);
}

.pill--sync_failed {
  background: var(--danger-soft);
  color: var(--danger);
}

.pill--in_review {
  background: #fffbeb;
  color: #b45309;
}

.empty-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted);
  padding: 12px;
}
</style>
