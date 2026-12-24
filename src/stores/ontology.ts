import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  hasEkbReference,
  type BusinessFilterSpec,
  CopilotSession,
  CopilotToolEvent,
  CopilotTurnInput,
  CreateVersionInput,
  CreateWorkspaceInput,
  LinkTypeSpec,
  MetricSpec,
  ObjectTypeSpec,
  OntologyDraft,
  OntologyProposalBatch,
  OntologyVersionRecord,
  OntologyWorkspaceDetail,
  OntologyWorkspaceSummary,
  PrePublishValidationReport,
  PropertySpec,
  SchemaDriftReport,
  UpdateWorkspaceInput,
  VersionDiffResult,
  WorkspaceSkill,
} from '@shared'
import { studioApi } from '@/api/studioApi'

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected error'
}

/**
 * Safely deep-clones Vue 3 reactive Proxy objects (where structuredClone throws DataCloneError).
 */
function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function toSummary(detail: OntologyWorkspaceDetail): OntologyWorkspaceSummary {
  return {
    id: detail.id,
    name: detail.name,
    description: detail.description,
    primaryDomainFqn: detail.primaryDomainFqn,
    selectedTablesCount: detail.selectedTablesCount,
    skillsCount: detail.skillsCount,
    enabledSkillsCount: detail.enabledSkillsCount,
    objectCount: detail.objectCount,
    linkCount: detail.linkCount,
    metricCount: detail.metricCount,
    filterCount: detail.filterCount,
    activeVersionId: detail.activeVersionId,
    activeVersionNumber: detail.activeVersionNumber,
    pendingProposalCount: detail.pendingProposalCount,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  }
}

export function computeAutoLayout(draft: OntologyDraft): OntologyDraft {
  const objects = draft.objects.map((o) => clonePlain(o))
  if (objects.length === 0) return { ...draft, objects }

  // Rank nodes via outgoing link degrees so hub/parent entities sit neatly on the left/top
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const o of objects) {
    inDegree.set(o.id, 0)
    adj.set(o.id, [])
  }
  for (const link of draft.links) {
    if (adj.has(link.sourceObjectId) && inDegree.has(link.targetObjectId)) {
      adj.get(link.sourceObjectId)!.push(link.targetObjectId)
      inDegree.set(link.targetObjectId, (inDegree.get(link.targetObjectId) ?? 0) + 1)
    }
  }

  const visited = new Set<string>()
  const layers = new Map<number, ObjectTypeSpec[]>()
  const queue: Array<{ id: string; depth: number }> = []

  for (const o of objects) {
    if ((inDegree.get(o.id) ?? 0) === 0) {
      queue.push({ id: o.id, depth: 0 })
      visited.add(o.id)
    }
  }
  if (queue.length === 0) {
    queue.push({ id: objects[0].id, depth: 0 })
    visited.add(objects[0].id)
  }

  const byId = new Map(objects.map((o) => [o.id, o]))
  while (queue.length > 0) {
    const { id, depth } = queue.shift()!
    const obj = byId.get(id)
    if (!obj) continue
    const col = layers.get(depth) ?? []
    col.push(obj)
    layers.set(depth, col)
    for (const next of adj.get(id) ?? []) {
      if (!visited.has(next)) {
        visited.add(next)
        queue.push({ id: next, depth: depth + 1 })
      }
    }
  }

  // Place disconnected nodes in a clean trailing grid layer
  let maxDepth = layers.size > 0 ? Math.max(...layers.keys()) : 0
  for (const o of objects) {
    if (!visited.has(o.id)) {
      const col = layers.get(maxDepth) ?? []
      if (col.length >= 3) {
        maxDepth += 1
      }
      const targetCol = layers.get(maxDepth) ?? []
      targetCol.push(o)
      layers.set(maxDepth, targetCol)
      visited.add(o.id)
    }
  }

  const COL_GAP = 300
  const ROW_GAP = 130
  for (const [depth, colObjs] of layers.entries()) {
    colObjs.forEach((obj, rowIdx) => {
      obj.position = {
        x: 60 + depth * COL_GAP,
        y: 60 + rowIdx * ROW_GAP,
      }
    })
  }

  return { ...draft, objects }
}

export const useOntologyStore = defineStore('ontology', () => {
  const workspaces = ref<OntologyWorkspaceSummary[]>([])
  const workspacesLoaded = ref(false)
  const workspacesLoading = ref(false)
  const workspacesError = ref<string | null>(null)

  const activeWorkspace = ref<OntologyWorkspaceDetail | null>(null)
  const workspaceLoading = ref(false)
  const workspaceError = ref<string | null>(null)
  const saving = ref(false)
  const saveError = ref<string | null>(null)
  const driftReport = ref<SchemaDriftReport | null>(null)
  const driftLoading = ref(false)
  const pendingProposal = ref<OntologyProposalBatch | null>(null)
  const proposalLoading = ref(false)
  const copilotSession = ref<CopilotSession | null>(null)
  const copilotLoading = ref(false)
  const copilotStreamText = ref('')
  const copilotReasoningText = ref('')
  const copilotStatusHint = ref('')
  const copilotLiveSteps = ref<CopilotToolEvent[]>([])
  let copilotAbortController: AbortController | null = null
  const versions = ref<OntologyVersionRecord[]>([])
  const versionsLoading = ref(false)
  const validationReport = ref<PrePublishValidationReport | null>(null)
  const validationLoading = ref(false)
  const syncingVersionId = ref<string | null>(null)

  async function syncVersion(versionId: string): Promise<OntologyVersionRecord | null> {
    const ws = activeWorkspace.value
    if (!ws) return null
    syncingVersionId.value = versionId
    saveError.value = null
    try {
      const updated = await studioApi.syncVersion(ws.id, versionId)
      await Promise.all([loadWorkspace(ws.id), loadVersions(ws.id)])
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      return null
    } finally {
      syncingVersionId.value = null
    }
  }

  async function rollbackToVersion(versionId: string): Promise<OntologyVersionRecord | null> {
    const ws = activeWorkspace.value
    if (!ws) return null
    syncingVersionId.value = versionId
    saveError.value = null
    try {
      const updated = await studioApi.rollbackVersion(ws.id, versionId)
      await Promise.all([loadWorkspace(ws.id), loadVersions(ws.id)])
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      return null
    } finally {
      syncingVersionId.value = null
    }
  }

  async function loadVersions(workspaceId?: string): Promise<OntologyVersionRecord[]> {
    const targetId = workspaceId ?? activeWorkspace.value?.id
    if (!targetId) return []
    versionsLoading.value = true
    try {
      versions.value = await studioApi.listVersions(targetId)
      return versions.value
    } catch {
      return []
    } finally {
      versionsLoading.value = false
    }
  }

  async function runPrePublishValidation(
    workspaceId?: string,
  ): Promise<PrePublishValidationReport | null> {
    const targetId = workspaceId ?? activeWorkspace.value?.id
    if (!targetId) return null
    validationLoading.value = true
    try {
      const report = await studioApi.validatePrePublish(targetId)
      validationReport.value = report
      return report
    } finally {
      validationLoading.value = false
    }
  }

  async function publishVersion(
    input: CreateVersionInput,
  ): Promise<OntologyVersionRecord> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    saving.value = true
    saveError.value = null
    try {
      const res = await studioApi.createVersion(ws.id, input)
      validationReport.value = res.validation
      await Promise.all([loadWorkspace(ws.id), loadVersions(ws.id)])
      return res.version
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function loadDiff(fromRef: string, toRef: string): Promise<VersionDiffResult | null> {
    const ws = activeWorkspace.value
    if (!ws) return null
    return studioApi.diffVersions(ws.id, fromRef, toRef)
  }

  async function loadCopilotSession(workspaceId?: string): Promise<CopilotSession | null> {
    const targetId = workspaceId ?? activeWorkspace.value?.id
    if (!targetId) return null
    try {
      const session = await studioApi.getCopilotSession(targetId)
      copilotSession.value = session
      return session
    } catch {
      return null
    }
  }

  function upsertLiveStep(step: CopilotToolEvent): void {
    const idx = copilotLiveSteps.value.findIndex((s) => s.id === step.id)
    if (idx >= 0) {
      copilotLiveSteps.value.splice(idx, 1, step)
    } else {
      copilotLiveSteps.value.push(step)
    }
  }

  async function cancelCopilotTurn(): Promise<void> {
    const ws = activeWorkspace.value
    if (copilotAbortController) {
      copilotAbortController.abort()
      copilotAbortController = null
    }
    if (ws) {
      try {
        await studioApi.cancelCopilotTurn(ws.id)
      } catch {
        // ignore cancel network error
      }
    }
  }

  async function sendCopilotTurn(input: CopilotTurnInput): Promise<void> {
    const ws = activeWorkspace.value
    if (!ws) return
    copilotLoading.value = true
    copilotStreamText.value = ''
    copilotReasoningText.value = ''
    copilotStatusHint.value = hasEkbReference(input)
      ? 'Connecting to Enterprise Knowledge Base (EKB) & DataAgent…'
      : 'Connecting to DataAgent…'
    copilotLiveSteps.value = []
    saveError.value = null
    copilotAbortController = new AbortController()
    try {
      const res = await studioApi.streamCopilotTurn(
        ws.id,
        input,
        (event) => {
          if (event.type === 'run_started') {
            copilotStatusHint.value = 'DataAgent running · Analyzing tables & reasoning…'
          } else if (event.type === 'text_delta') {
            copilotStreamText.value += event.delta
          } else if (event.type === 'reasoning_delta') {
            copilotReasoningText.value += event.delta
          } else if (event.type === 'tool_start') {
            copilotStatusHint.value = `Running tool: ${event.name}`
            upsertLiveStep({
              id: event.id,
              kind: 'tool',
              name: event.name,
              status: 'running',
              summary: 'Preparing tool call…',
            })
          } else if (event.type === 'tool_progress') {
            copilotStatusHint.value = `${event.name}: ${event.summary}`
            upsertLiveStep({
              id: event.id,
              kind: 'tool',
              name: event.name,
              status: 'running',
              summary: event.summary,
            })
          } else if (event.type === 'tool_result') {
            upsertLiveStep({
              id: event.id,
              kind: 'tool',
              name: event.name,
              status: event.status,
              summary: event.summary,
            })
          } else if (event.type === 'subagent_start') {
            copilotStatusHint.value = `Delegating to subagent: ${event.name}`
            upsertLiveStep({
              id: event.id,
              kind: 'subagent',
              name: event.name,
              status: 'running',
              summary: 'Subagent running…',
            })
          } else if (event.type === 'subagent_finish') {
            upsertLiveStep({
              id: event.id,
              kind: 'subagent',
              name: event.name,
              status: event.status,
              summary: event.summary,
            })
          } else if (event.type === 'turn_completed') {
            copilotSession.value = event.response.session
            if (event.response.proposal) {
              pendingProposal.value = event.response.proposal
            }
          }
        },
        copilotAbortController.signal,
      )
      if (res) {
        copilotSession.value = res.session
        if (res.proposal) {
          pendingProposal.value = res.proposal
        }
        await loadWorkspace(ws.id)
      }
    } catch (err) {
      saveError.value = errMsg(err)
    } finally {
      copilotLoading.value = false
      copilotStreamText.value = ''
      copilotReasoningText.value = ''
      copilotStatusHint.value = ''
      copilotLiveSteps.value = []
      copilotAbortController = null
    }
  }

  async function loadPendingProposal(workspaceId?: string): Promise<OntologyProposalBatch | null> {
    const targetId = workspaceId ?? activeWorkspace.value?.id
    if (!targetId) return null
    try {
      const batch = await studioApi.getPendingProposal(targetId)
      pendingProposal.value = batch
      return batch
    } catch {
      return null
    }
  }

  async function generateInitialDraft(
    options: { tableFqns?: string[]; instruction?: string } = {},
  ): Promise<OntologyProposalBatch> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    proposalLoading.value = true
    saveError.value = null
    try {
      const batch = await studioApi.generateInitialDraft(ws.id, options)
      pendingProposal.value = batch
      await loadWorkspace(ws.id)
      return batch
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      proposalLoading.value = false
    }
  }

  async function editProposalItem(
    itemId: string,
    after: Record<string, unknown>,
  ): Promise<OntologyProposalBatch> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const updated = await studioApi.editProposalItem(ws.id, itemId, after)
    pendingProposal.value = updated
    return updated
  }

  async function resolveProposalItem(
    itemId: string,
    action: 'accept' | 'reject',
  ): Promise<void> {
    const ws = activeWorkspace.value
    if (!ws) return
    saving.value = true
    saveError.value = null
    try {
      const res = await studioApi.resolveProposalItem(ws.id, itemId, action)
      activeWorkspace.value = res.workspace
      pendingProposal.value = res.proposal
      syncSummary(res.workspace)
    } catch (err) {
      saveError.value = errMsg(err)
    } finally {
      saving.value = false
    }
  }

  async function resolveAllProposals(action: 'accept' | 'reject'): Promise<void> {
    const ws = activeWorkspace.value
    if (!ws) return
    saving.value = true
    saveError.value = null
    try {
      const res = await studioApi.resolveAllProposals(ws.id, action)
      activeWorkspace.value = res.workspace
      pendingProposal.value = res.proposal
      syncSummary(res.workspace)
    } catch (err) {
      saveError.value = errMsg(err)
    } finally {
      saving.value = false
    }
  }

  async function refreshDrift(workspaceId?: string): Promise<SchemaDriftReport | null> {
    const targetId = workspaceId ?? activeWorkspace.value?.id
    if (!targetId) return null
    driftLoading.value = true
    try {
      const report = await studioApi.getWorkspaceDrift(targetId)
      driftReport.value = report
      return report
    } catch {
      return null
    } finally {
      driftLoading.value = false
    }
  }

  function syncSummary(detail: OntologyWorkspaceDetail): void {
    const summary = toSummary(detail)
    const idx = workspaces.value.findIndex((w) => w.id === detail.id)
    if (idx >= 0) {
      workspaces.value.splice(idx, 1, summary)
    } else {
      workspaces.value.unshift(summary)
    }
  }

  async function loadWorkspaces(): Promise<void> {
    workspacesLoading.value = true
    workspacesError.value = null
    try {
      workspaces.value = await studioApi.listWorkspaces()
      workspacesLoaded.value = true
    } catch (err) {
      workspacesError.value = errMsg(err)
    } finally {
      workspacesLoading.value = false
    }
  }

  async function loadWorkspace(workspaceId: string): Promise<OntologyWorkspaceDetail | null> {
    if (!workspaceId) return null
    workspaceLoading.value = true
    workspaceError.value = null
    try {
      const detail = await studioApi.getWorkspace(workspaceId)
      activeWorkspace.value = detail
      syncSummary(detail)
      return detail
    } catch (err) {
      workspaceError.value = errMsg(err)
      return null
    } finally {
      workspaceLoading.value = false
    }
  }

  async function createWorkspace(input: CreateWorkspaceInput): Promise<OntologyWorkspaceDetail> {
    saving.value = true
    saveError.value = null
    try {
      const created = await studioApi.createWorkspace(input)
      activeWorkspace.value = created
      syncSummary(created)
      return created
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function updateWorkspaceMeta(
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<OntologyWorkspaceDetail> {
    saving.value = true
    saveError.value = null
    try {
      const updated = await studioApi.updateWorkspace(workspaceId, input)
      if (activeWorkspace.value?.id === workspaceId) {
        activeWorkspace.value = updated
      }
      syncSummary(updated)
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function deleteWorkspace(workspaceId: string): Promise<void> {
    saving.value = true
    saveError.value = null
    try {
      await studioApi.deleteWorkspace(workspaceId)
      workspaces.value = workspaces.value.filter((w) => w.id !== workspaceId)
      if (activeWorkspace.value?.id === workspaceId) {
        activeWorkspace.value = null
      }
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function saveWorkspaceSkills(skills: WorkspaceSkill[]): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) {
      throw new Error('No active workspace selected.')
    }
    saving.value = true
    saveError.value = null
    try {
      const updated = await studioApi.saveWorkspaceSkills(ws.id, skills)
      activeWorkspace.value = updated
      syncSummary(updated)
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function saveDraft(nextDraft: OntologyDraft): Promise<OntologyWorkspaceDetail> {
    if (!activeWorkspace.value) {
      throw new Error('No active workspace selected.')
    }
    saving.value = true
    saveError.value = null
    try {
      const updated = await studioApi.saveDraft(activeWorkspace.value.id, nextDraft)
      activeWorkspace.value = updated
      syncSummary(updated)
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function upsertObject(obj: ObjectTypeSpec): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const plainObj = clonePlain(obj)
    const idx = draft.objects.findIndex((item) => item.id === plainObj.id)
    if (idx >= 0) {
      draft.objects[idx] = plainObj
    } else {
      const offset = draft.objects.length
      draft.objects.push({
        ...plainObj,
        position: plainObj.position ?? {
          x: 80 + (offset % 3) * 320,
          y: 80 + Math.floor(offset / 3) * 220,
        },
      })
    }
    return saveDraft(draft)
  }

  async function deleteObject(objectId: string, cascade = false): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    saving.value = true
    saveError.value = null
    try {
      const updated = await studioApi.deleteObjectType(ws.id, objectId, cascade)
      activeWorkspace.value = updated
      syncSummary(updated)
      return updated
    } catch (err) {
      saveError.value = errMsg(err)
      throw err
    } finally {
      saving.value = false
    }
  }

  async function upsertProperty(
    objectId: string,
    prop: PropertySpec,
  ): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const obj = draft.objects.find((item) => item.id === objectId)
    if (!obj) throw new Error(`Object Type "${objectId}" not found.`)
    const plainProp = clonePlain(prop)
    const idx = obj.properties.findIndex((p) => p.id === plainProp.id)
    if (idx >= 0) {
      obj.properties[idx] = plainProp
    } else {
      obj.properties.push(plainProp)
    }
    return saveDraft(draft)
  }

  async function deleteProperty(
    objectId: string,
    propertyId: string,
  ): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const obj = draft.objects.find((item) => item.id === objectId)
    if (!obj) throw new Error(`Object Type "${objectId}" not found.`)
    obj.properties = obj.properties.filter((p) => p.id !== propertyId)
    return saveDraft(draft)
  }

  async function upsertLink(link: LinkTypeSpec): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const plainLink = clonePlain(link)
    const idx = draft.links.findIndex((item) => item.id === plainLink.id)
    if (idx >= 0) {
      draft.links[idx] = plainLink
    } else {
      draft.links.push(plainLink)
    }
    return saveDraft(draft)
  }

  async function deleteLink(linkId: string): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    draft.links = draft.links.filter((l) => l.id !== linkId)
    return saveDraft(draft)
  }

  async function upsertMetric(metric: MetricSpec): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const plainMetric = clonePlain(metric)
    const idx = draft.metrics.findIndex((item) => item.id === plainMetric.id)
    if (idx >= 0) {
      draft.metrics[idx] = plainMetric
    } else {
      draft.metrics.push(plainMetric)
    }
    return saveDraft(draft)
  }

  async function deleteMetric(metricId: string): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    draft.metrics = draft.metrics.filter((m) => m.id !== metricId)
    return saveDraft(draft)
  }

  async function upsertBusinessFilter(
    filter: BusinessFilterSpec,
  ): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    const plainFilter = clonePlain(filter)
    const idx = draft.businessFilters.findIndex((item) => item.id === plainFilter.id)
    if (idx >= 0) {
      draft.businessFilters[idx] = plainFilter
    } else {
      draft.businessFilters.push(plainFilter)
    }
    return saveDraft(draft)
  }

  async function deleteBusinessFilter(filterId: string): Promise<OntologyWorkspaceDetail> {
    const ws = activeWorkspace.value
    if (!ws) throw new Error('No active workspace.')
    const draft = clonePlain(ws.draft)
    draft.businessFilters = draft.businessFilters.filter((f) => f.id !== filterId)
    return saveDraft(draft)
  }

  async function applyAutoLayout(): Promise<OntologyWorkspaceDetail | null> {
    const ws = activeWorkspace.value
    if (!ws) return null
    return saveDraft(computeAutoLayout(ws.draft))
  }

  return {
    workspaces,
    workspacesLoaded,
    workspacesLoading,
    workspacesError,
    activeWorkspace,
    workspaceLoading,
    workspaceError,
    saving,
    saveError,
    driftReport,
    driftLoading,
    pendingProposal,
    proposalLoading,
    copilotSession,
    copilotLoading,
    copilotStreamText,
    copilotReasoningText,
    copilotStatusHint,
    copilotLiveSteps,
    versions,
    versionsLoading,
    validationReport,
    validationLoading,
    syncingVersionId,
    refreshDrift,
    loadPendingProposal,
    loadCopilotSession,
    sendCopilotTurn,
    cancelCopilotTurn,
    loadVersions,
    runPrePublishValidation,
    publishVersion,
    syncVersion,
    rollbackToVersion,
    loadDiff,
    generateInitialDraft,
    editProposalItem,
    resolveProposalItem,
    resolveAllProposals,
    loadWorkspaces,
    loadWorkspace,
    createWorkspace,
    updateWorkspaceMeta,
    deleteWorkspace,
    saveWorkspaceSkills,
    saveDraft,
    upsertObject,
    deleteObject,
    upsertProperty,
    deleteProperty,
    upsertLink,
    deleteLink,
    upsertMetric,
    deleteMetric,
    upsertBusinessFilter,
    deleteBusinessFilter,
    applyAutoLayout,
  }
})
