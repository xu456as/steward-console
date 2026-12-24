<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertCircle,
  Bot,
  FolderPlus,
  Globe,
  History,
  Loader2,
  Pencil,
  Plus,
  Rocket,
  Trash2,
} from 'lucide-vue-next'
import CatalogScopeModal from '@/components/ontology/CatalogScopeModal.vue'
import CopilotPanel from '@/components/ontology/CopilotPanel.vue'
import ModelingCanvas, { type CanvasDiffBadge } from '@/components/ontology/ModelingCanvas.vue'
import ProposalReviewBar from '@/components/ontology/ProposalReviewBar.vue'
import PublishModal from '@/components/ontology/PublishModal.vue'
import StructuredEditors, { type EditorSection } from '@/components/ontology/StructuredEditors.vue'
import VersionHistoryPanel from '@/components/ontology/VersionHistoryPanel.vue'
import WorkspaceFormModal from '@/components/ontology/WorkspaceFormModal.vue'
import WorkspaceSkillsModal from '@/components/ontology/WorkspaceSkillsModal.vue'
import { useOntologyStore } from '@/stores/ontology'
import type {
  BusinessFilterSpec,
  CreateVersionInput,
  CreateWorkspaceInput,
  LinkTypeSpec,
  MetricSpec,
  ObjectTypeSpec,
  OntologyDraft,
  PropertySpec,
  ValidationIssue,
  WorkspaceSkill,
} from '@shared'

const route = useRoute()
const router = useRouter()
const ontologyStore = useOntologyStore()

type LayoutMode = 'canvas' | 'table' | 'versions'
const layoutMode = ref<LayoutMode>('canvas')
const canvasInspectorOpen = ref(false)
const editorSection = ref<EditorSection>('models')
const selectedObjectId = ref<string | null>(null)
const selectedLinkId = ref<string | null>(null)
const showCreateModal = ref(false)
const showEditModal = ref(false)
const showCatalogPicker = ref(false)
const catalogPickerMode = ref<'scope' | 'ai-draft'>('scope')
const showSkillsModal = ref(false)
const showPublishModal = ref(false)
const showCopilot = ref(true)
const publishError = ref<string | null>(null)
const modalError = ref<string | null>(null)
const skillsError = ref<string | null>(null)

const workspaceId = computed(() => String(route.params.workspaceId ?? ''))
const workspace = computed(() => ontologyStore.activeWorkspace)

const pendingProposalItems = computed(() =>
  (ontologyStore.pendingProposal?.items ?? []).filter((i) => i.status === 'pending'),
)

const ghostObjects = computed(() =>
  pendingProposalItems.value
    .filter((i) => i.entityType === 'object' && i.changeType === 'add' && i.after)
    .map((i) => ({ ...(i.after as unknown as ObjectTypeSpec), proposalItemId: i.id })),
)

const ghostLinks = computed(() =>
  pendingProposalItems.value
    .filter((i) => i.entityType === 'link' && i.changeType === 'add' && i.after)
    .map((i) => ({ ...(i.after as unknown as LinkTypeSpec), proposalItemId: i.id })),
)

const objectDiffMap = computed<Record<string, CanvasDiffBadge>>(() => {
  const map: Record<string, CanvasDiffBadge> = {}
  for (const item of pendingProposalItems.value) {
    if (item.entityType === 'object' && item.changeType !== 'add') {
      map[item.targetId] = {
        changeType: item.changeType,
        proposalItemId: item.id,
        summary: item.title,
      }
    }
  }
  return map
})

const linkDiffMap = computed<Record<string, CanvasDiffBadge>>(() => {
  const map: Record<string, CanvasDiffBadge> = {}
  for (const item of pendingProposalItems.value) {
    if (item.entityType === 'link' && item.changeType !== 'add') {
      map[item.targetId] = {
        changeType: item.changeType,
        proposalItemId: item.id,
        summary: item.title,
      }
    }
  }
  return map
})

const driftObjectIds = computed(() => {
  const ids = new Set<string>()
  for (const issue of ontologyStore.driftReport?.issues ?? []) {
    if (issue.severity !== 'error') continue
    if (issue.entityKind === 'object') ids.add(issue.entityId)
    if (issue.entityKind === 'property' && issue.parentObjectId) ids.add(issue.parentObjectId)
  }
  return ids
})

const driftLinkIds = computed(() => {
  const ids = new Set<string>()
  for (const issue of ontologyStore.driftReport?.issues ?? []) {
    if (issue.severity === 'error' && issue.entityKind === 'link') ids.add(issue.entityId)
  }
  return ids
})

async function ensureActiveWorkspace(): Promise<void> {
  if (!ontologyStore.workspacesLoaded) {
    await ontologyStore.loadWorkspaces()
  }

  if (workspaceId.value) {
    if (ontologyStore.activeWorkspace?.id !== workspaceId.value) {
      await ontologyStore.loadWorkspace(workspaceId.value)
    }
    void ontologyStore.refreshDrift(workspaceId.value)
    void ontologyStore.loadPendingProposal(workspaceId.value)
    void ontologyStore.loadCopilotSession(workspaceId.value)
    void ontologyStore.loadVersions(workspaceId.value)
  } else if (ontologyStore.workspaces.length > 0) {
    const first = ontologyStore.workspaces[0]
    await router.replace(`/ontologies/${first.id}`)
  }
}

const showStructuredEditors = computed(
  () => layoutMode.value === 'table' || (layoutMode.value === 'canvas' && canvasInspectorOpen.value),
)

const workspaceLayoutClass = computed(() =>
  layoutMode.value === 'canvas' && canvasInspectorOpen.value
    ? 'layout--split'
    : `layout--${layoutMode.value}`,
)

function setLayoutMode(mode: LayoutMode): void {
  layoutMode.value = mode
  if (mode === 'canvas') {
    canvasInspectorOpen.value = false
  }
}

watch(layoutMode, (mode) => {
  if (mode === 'versions') {
    showCopilot.value = false
  }
})

function handleSwitchCanvasTableView(mode: 'canvas' | 'table'): void {
  setLayoutMode(mode)
}

function handleOpenDraft(): void {
  layoutMode.value = 'canvas'
  canvasInspectorOpen.value = false
  showCopilot.value = true
}

function handleCanvasSelectObject(objectId: string): void {
  selectedObjectId.value = objectId
  selectedLinkId.value = null
  if (layoutMode.value === 'canvas') {
    canvasInspectorOpen.value = true
  }
}

function handleCanvasSelectLink(linkId: string): void {
  selectedLinkId.value = linkId
  if (layoutMode.value === 'canvas') {
    canvasInspectorOpen.value = true
  }
}

function handleCloseCanvasInspector(): void {
  canvasInspectorOpen.value = false
  selectedObjectId.value = null
  selectedLinkId.value = null
}

watch(
  workspaceId,
  () => {
    selectedObjectId.value = null
    selectedLinkId.value = null
    canvasInspectorOpen.value = false
    editorSection.value = 'models'
    void ensureActiveWorkspace()
  },
  { immediate: true },
)

onMounted(() => {
  void ensureActiveWorkspace()
})

async function handleCreateWorkspace(input: CreateWorkspaceInput): Promise<void> {
  modalError.value = null
  try {
    const created = await ontologyStore.createWorkspace(input)
    showCreateModal.value = false
    await router.push(`/ontologies/${created.id}`)
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : 'Failed to create workspace.'
  }
}

async function handleEditWorkspace(input: CreateWorkspaceInput): Promise<void> {
  if (!workspace.value) return
  modalError.value = null
  try {
    await ontologyStore.updateWorkspaceMeta(workspace.value.id, input)
    showEditModal.value = false
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : 'Failed to update workspace.'
  }
}

async function handleDeleteWorkspace(): Promise<void> {
  if (!workspace.value) return
  const id = workspace.value.id
  await ontologyStore.deleteWorkspace(id)
  if (ontologyStore.workspaces.length > 0) {
    await router.push(`/ontologies/${ontologyStore.workspaces[0].id}`)
  } else {
    await router.push('/ontologies')
  }
}

function handleMoveObject(payload: { objectId: string; x: number; y: number }): void {
  if (!workspace.value) return
  const target = workspace.value.draft.objects.find((o) => o.id === payload.objectId)
  if (!target) return
  void ontologyStore.upsertObject({
    ...target,
    position: { x: payload.x, y: payload.y },
  })
}

function handleUpsertObject(obj: ObjectTypeSpec): void {
  void ontologyStore.upsertObject(obj)
}

function handleDeleteObject(payload: { objectId: string; cascade: boolean }): void {
  void ontologyStore.deleteObject(payload.objectId, payload.cascade)
  if (selectedObjectId.value === payload.objectId) {
    selectedObjectId.value = null
  }
}

function handleUpsertProperty(payload: { objectId: string; property: PropertySpec }): void {
  void ontologyStore.upsertProperty(payload.objectId, payload.property)
}

function handleDeleteProperty(payload: { objectId: string; propertyId: string }): void {
  void ontologyStore.deleteProperty(payload.objectId, payload.propertyId)
}

function handleUpsertLink(link: LinkTypeSpec): void {
  void ontologyStore.upsertLink(link)
}

function handleDeleteLink(linkId: string): void {
  void ontologyStore.deleteLink(linkId)
  if (selectedLinkId.value === linkId) selectedLinkId.value = null
}

function handleUpsertMetric(metric: MetricSpec): void {
  void ontologyStore.upsertMetric(metric)
}

function handleDeleteMetric(metricId: string): void {
  void ontologyStore.deleteMetric(metricId)
}

function handleUpsertFilter(filter: BusinessFilterSpec): void {
  void ontologyStore.upsertBusinessFilter(filter)
}

function handleDeleteFilter(filterId: string): void {
  void ontologyStore.deleteBusinessFilter(filterId)
}

function openCatalogScopePicker(): void {
  catalogPickerMode.value = 'scope'
  showCatalogPicker.value = true
}

async function handleSaveCatalogScope(selectedTables: string[]): Promise<void> {
  if (!workspace.value) return
  const triggerAiDraftAfterSave = catalogPickerMode.value === 'ai-draft'
  await ontologyStore.updateWorkspaceMeta(workspace.value.id, { selectedTables })
  showCatalogPicker.value = false
  void ontologyStore.refreshDrift(workspace.value.id)
  if (triggerAiDraftAfterSave && selectedTables.length > 0) {
    showCopilot.value = true
    await ontologyStore.sendCopilotTurn({ triggerInitialDraft: true })
  }
}

function openSkillsModal(): void {
  skillsError.value = null
  showSkillsModal.value = true
}

async function handleSaveSkills(skills: WorkspaceSkill[]): Promise<void> {
  if (!workspace.value) return
  skillsError.value = null
  try {
    await ontologyStore.saveWorkspaceSkills(skills)
    showSkillsModal.value = false
  } catch (err) {
    skillsError.value = err instanceof Error ? err.message : 'Failed to save workspace skills.'
  }
}

async function handleSaveFullDraft(draft: OntologyDraft): Promise<void> {
  await ontologyStore.saveDraft(draft)
  void ontologyStore.refreshDrift()
}

function handleRunAiDraft(): void {
  if (!workspace.value) return
  catalogPickerMode.value = 'ai-draft'
  showCatalogPicker.value = true
}

async function handleEditProposalItem(payload: {
  itemId: string
  after: Record<string, unknown>
}): Promise<void> {
  await ontologyStore.editProposalItem(payload.itemId, payload.after)
}

async function handlePublishVersion(input: CreateVersionInput): Promise<void> {
  publishError.value = null
  try {
    await ontologyStore.publishVersion(input)
    showPublishModal.value = false
    layoutMode.value = 'versions'
  } catch (err) {
    publishError.value = err instanceof Error ? err.message : 'Failed to publish version.'
  }
}

function handleJumpToIssue(issue: ValidationIssue): void {
  showPublishModal.value = false
  layoutMode.value = 'canvas'
  canvasInspectorOpen.value = true
  if (
    issue.code === 'MISSING_PRIMARY_TABLE' ||
    issue.code === 'SCHEMA_DRIFT' ||
    issue.code === 'MISSING_LINK_BINDING'
  ) {
    editorSection.value = 'bindings'
  } else {
    editorSection.value = 'models'
  }
  if (issue.entityKind === 'object' && issue.entityId) {
    selectedObjectId.value = issue.entityId
    selectedLinkId.value = null
  } else if (issue.parentObjectId) {
    selectedObjectId.value = issue.parentObjectId
    selectedLinkId.value = null
  } else if (issue.entityKind === 'link' && issue.entityId) {
    selectedLinkId.value = issue.entityId
  }
}
</script>

<template>
  <section class="studio-view">
    <div v-if="ontologyStore.workspaceLoading && !workspace" class="panel state-box">
      <Loader2 :size="20" class="spin" />
      <p>Loading Ontology Workspace…</p>
    </div>

    <div v-else-if="!workspace" class="panel state-box">
      <FolderPlus :size="28" class="state-box__icon" />
      <h2>Create Your First Ontology Workspace</h2>
      <p>
        Organize business concepts, links, metrics, and physical OpenMetadata bindings into
        versioned Ontology Workspaces.
      </p>
      <button type="button" class="btn-primary" @click="showCreateModal = true">
        <Plus :size="15" />
        New Ontology Workspace
      </button>
    </div>

    <template v-else>
      <header class="studio-header panel">
        <div class="studio-header__info">
          <div class="title-row">
            <h1>{{ workspace.name }}</h1>
            <span class="version-pill">
              {{ workspace.activeVersionNumber ? `v${workspace.activeVersionNumber} Active` : 'Draft' }}
            </span>
            <span v-if="workspace.primaryDomainFqn" class="domain-pill">
              <Globe :size="12" />
              {{ workspace.primaryDomainFqn }}
            </span>
            <button
              type="button"
              class="icon-action"
              title="Rename or edit workspace metadata"
              @click="showEditModal = true"
            >
              <Pencil :size="13" />
            </button>
            <button
              type="button"
              class="icon-action icon-action--danger"
              title="Delete workspace"
              @click="handleDeleteWorkspace"
            >
              <Trash2 :size="13" />
            </button>
            <button
              type="button"
              class="icon-action icon-action--versions"
              :class="{ 'is-active': layoutMode === 'versions' }"
              title="Versions"
              aria-label="Versions"
              :aria-pressed="layoutMode === 'versions'"
              @click="setLayoutMode(layoutMode === 'versions' ? 'canvas' : 'versions')"
            >
              <History :size="13" />
            </button>
          </div>
          <p v-if="workspace.description" class="workspace-desc">{{ workspace.description }}</p>
        </div>

        <div v-if="layoutMode !== 'versions'" class="studio-header__controls">
          <button
            type="button"
            class="btn-outline"
            :class="{ 'is-active-outline': showCopilot }"
            @click="showCopilot = !showCopilot"
          >
            <Bot :size="13" />
            Top-down refine
          </button>

          <button
            type="button"
            class="btn-primary btn-compact"
            @click="
              publishError = null;
              showPublishModal = true
            "
          >
            <Rocket :size="13" />
            Publish Version
          </button>
        </div>
      </header>

      <p v-if="ontologyStore.saveError" class="save-error" role="alert">
        <AlertCircle :size="14" />
        {{ ontologyStore.saveError }}
      </p>

      <ProposalReviewBar
        v-if="ontologyStore.pendingProposal"
        :batch="ontologyStore.pendingProposal"
        :saving="ontologyStore.saving"
        :objects="workspace.draft.objects"
        @accept-item="ontologyStore.resolveProposalItem($event, 'accept')"
        @reject-item="ontologyStore.resolveProposalItem($event, 'reject')"
        @edit-item="handleEditProposalItem"
        @accept-all="ontologyStore.resolveAllProposals('accept')"
        @reject-all="ontologyStore.resolveAllProposals('reject')"
      />

      <div class="studio-body">
        <div class="studio-workspace" :class="workspaceLayoutClass">
          <div v-if="layoutMode === 'canvas'" class="canvas-pane panel">
            <ModelingCanvas
              :draft="workspace.draft"
              :selected-object-id="selectedObjectId"
              :selected-link-id="selectedLinkId"
              :drift-object-ids="driftObjectIds"
              :drift-link-ids="driftLinkIds"
              :object-diff-map="objectDiffMap"
              :link-diff-map="linkDiffMap"
              :ghost-objects="ghostObjects"
              :ghost-links="ghostLinks"
              :view-mode="'canvas'"
              :inferring="ontologyStore.proposalLoading || ontologyStore.copilotLoading"
              @select-object="handleCanvasSelectObject"
              @select-link="handleCanvasSelectLink"
              @clear-selection="layoutMode === 'canvas' && handleCloseCanvasInspector()"
              @switch-view="handleSwitchCanvasTableView"
              @run-inferring="handleRunAiDraft"
              @move-object="handleMoveObject"
              @auto-layout="ontologyStore.applyAutoLayout()"
              @accept-proposal-item="ontologyStore.resolveProposalItem($event, 'accept')"
              @reject-proposal-item="ontologyStore.resolveProposalItem($event, 'reject')"
            />
          </div>

          <StructuredEditors
            v-if="showStructuredEditors"
            v-model:section="editorSection"
            class="editors-pane"
            :draft="workspace.draft"
            :selected-object-id="selectedObjectId"
            :selected-link-id="selectedLinkId"
            :saving="ontologyStore.saving"
            :closable="layoutMode === 'canvas'"
            :show-view-toggle="layoutMode === 'table'"
            :view-mode="layoutMode === 'table' ? 'table' : 'canvas'"
            :selected-tables="workspace.selectedTables"
            :drift-report="ontologyStore.driftReport"
            :drift-loading="ontologyStore.driftLoading"
            @close="handleCloseCanvasInspector"
            @switch-view="handleSwitchCanvasTableView"
            @open-catalog-picker="openCatalogScopePicker"
            @check-drift="ontologyStore.refreshDrift()"
            @save-draft="handleSaveFullDraft"
            @select-object="
              selectedObjectId = $event;
              selectedLinkId = null
            "
            @select-link="selectedLinkId = $event"
            @upsert-object="handleUpsertObject"
            @delete-object="handleDeleteObject"
            @upsert-property="handleUpsertProperty"
            @delete-property="handleDeleteProperty"
            @upsert-link="handleUpsertLink"
            @delete-link="handleDeleteLink"
            @upsert-metric="handleUpsertMetric"
            @delete-metric="handleDeleteMetric"
            @upsert-filter="handleUpsertFilter"
            @delete-filter="handleDeleteFilter"
          />

          <VersionHistoryPanel
            v-if="layoutMode === 'versions'"
            :draft="workspace.draft"
            :versions="ontologyStore.versions"
            :loading="ontologyStore.versionsLoading"
            :syncing-version-id="ontologyStore.syncingVersionId"
            @open-draft="handleOpenDraft"
            @sync-version="ontologyStore.syncVersion($event)"
            @rollback-version="ontologyStore.rollbackToVersion($event)"
          />
        </div>

        <CopilotPanel
          v-if="showCopilot"
          :session="ontologyStore.copilotSession"
          :loading="ontologyStore.copilotLoading"
          :streaming-text="ontologyStore.copilotStreamText"
          :reasoning-text="ontologyStore.copilotReasoningText"
          :status-hint="ontologyStore.copilotStatusHint"
          :live-steps="ontologyStore.copilotLiveSteps"
          :selected-table-count="workspace.selectedTables.length"
          :draft-object-count="workspace.draft.objects.length"
          :draft-link-count="workspace.draft.links.length"
          :pending-proposal="ontologyStore.pendingProposal"
          :skills="workspace.skills"
          @send-turn="ontologyStore.sendCopilotTurn($event)"
          @cancel-turn="ontologyStore.cancelCopilotTurn()"
          @open-skills="openSkillsModal"
          @accept-all-proposals="ontologyStore.resolveAllProposals('accept')"
        />
      </div>

      <CatalogScopeModal
        v-if="showCatalogPicker"
        :selected-tables="workspace.selectedTables"
        :primary-domain-fqn="workspace.primaryDomainFqn"
        :saving="ontologyStore.saving"
        :mode="catalogPickerMode"
        @close="showCatalogPicker = false"
        @save="handleSaveCatalogScope"
      />

      <WorkspaceSkillsModal
        v-if="showSkillsModal"
        :workspace-name="workspace.name"
        :skills="workspace.skills"
        :saving="ontologyStore.saving"
        :error="skillsError"
        @close="showSkillsModal = false"
        @save="handleSaveSkills"
      />

      <PublishModal
        v-if="showPublishModal"
        :validation="ontologyStore.validationReport"
        :loading="ontologyStore.validationLoading"
        :publishing="ontologyStore.saving"
        :error="publishError"
        @close="showPublishModal = false"
        @refresh="ontologyStore.runPrePublishValidation()"
        @publish="handlePublishVersion"
        @jump-to-issue="handleJumpToIssue"
      />
    </template>

    <WorkspaceFormModal
      v-if="showCreateModal"
      mode="create"
      :saving="ontologyStore.saving"
      :error="modalError"
      @close="showCreateModal = false"
      @submit="handleCreateWorkspace"
    />

    <WorkspaceFormModal
      v-if="showEditModal && workspace"
      mode="edit"
      :initial-name="workspace.name"
      :initial-description="workspace.description"
      :initial-domain-fqn="workspace.primaryDomainFqn"
      :saving="ontologyStore.saving"
      :error="modalError"
      @close="showEditModal = false"
      @submit="handleEditWorkspace"
    />
  </section>
</template>

<style scoped>
.studio-view {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.state-box {
  margin: auto;
  max-width: 440px;
  padding: 36px 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  color: var(--text-muted);
}

.state-box__icon {
  color: var(--accent);
}

.state-box h2 {
  font-size: 17px;
  color: var(--text);
}

.studio-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.title-row h1 {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.version-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 700;
}

.domain-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: #ecfeff;
  color: #0e7490;
  font-size: 11px;
  font-weight: 650;
}

.workspace-desc {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-muted);
}

.icon-action {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
}

.icon-action:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.icon-action--danger:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

.icon-action.is-active {
  border-color: #a5b4fc;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.studio-header__controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 34px;
  padding: 0 11px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.btn-outline:hover:not(:disabled) {
  background: var(--surface-soft);
  color: var(--text);
}

.btn-compact {
  height: 34px;
  padding: 0 14px;
  font-size: 12.5px;
}

.save-error {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 9px;
  background: var(--danger-soft);
  border: 1px solid #fecaca;
  color: var(--danger);
  font-size: 12px;
}

.btn-outline.is-active-outline {
  border-color: #a5b4fc;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.studio-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  gap: 12px;
}

.studio-workspace {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: grid;
  gap: 12px;
}

.studio-workspace.layout--split {
  grid-template-columns: minmax(0, 1.15fr) minmax(360px, 0.85fr);
}

.studio-workspace.layout--canvas,
.studio-workspace.layout--table,
.studio-workspace.layout--versions {
  grid-template-columns: 1fr;
}

.canvas-pane {
  display: flex;
  min-height: 0;
  overflow: hidden;
}

.editors-pane {
  min-height: 0;
}

@media (max-width: 1180px) {
  .studio-workspace.layout--split {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }
}
</style>
