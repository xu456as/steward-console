<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Database, Layers, Loader2, MessageSquarePlus, Sparkles, X } from 'lucide-vue-next'
import { studioApi } from '@/api/studioApi'
import type { OntologyVersionRecord, OntologyWorkspaceSummary, SandboxMode } from '@shared'

export interface NewSessionSelection {
  workspaceId: string
  mode: SandboxMode
  versionId: string | null
  versionLabel: string
}

const props = withDefaults(
  defineProps<{
    workspaces: OntologyWorkspaceSummary[]
    initialWorkspaceId?: string
    creating?: boolean
  }>(),
  {
    initialWorkspaceId: '',
    creating: false,
  },
)

const emit = defineEmits<{
  close: []
  confirm: [selection: NewSessionSelection]
}>()

const DRAFT_OPTION_KEY = '__draft__'

const selectedWorkspaceId = ref(
  props.workspaces.some((w) => w.id === props.initialWorkspaceId)
    ? props.initialWorkspaceId
    : (props.workspaces[0]?.id ?? ''),
)
const versions = ref<OntologyVersionRecord[]>([])
const loadingVersions = ref(false)
const selectedVersionKey = ref<string>(DRAFT_OPTION_KEY)

interface VersionOption {
  key: string
  mode: SandboxMode
  versionId: string | null
  versionLabel: string
  badge: string
  subtitle: string
}

const versionOptions = computed<VersionOption[]>(() => {
  const publishedOpts: VersionOption[] = versions.value.map((v) => ({
    key: v.id,
    mode: 'published',
    versionId: v.id,
    versionLabel: `v${v.versionNumber}`,
    badge: v.isActive ? `Active · ${v.syncStatus}` : v.syncStatus,
    subtitle: `${v.snapshot.objects.length} objects · ${v.snapshot.links.length} links${v.releaseNotes ? ` · ${v.releaseNotes}` : ''}`,
  }))

  const ws = props.workspaces.find((w) => w.id === selectedWorkspaceId.value)
  const draftOpt: VersionOption = {
    key: DRAFT_OPTION_KEY,
    mode: 'draft',
    versionId: null,
    versionLabel: 'Draft',
    badge: 'Working Copy',
    subtitle: ws
      ? `${ws.objectCount} objects · ${ws.linkCount} links · Local editable draft`
      : 'Local editable draft',
  }

  return [...publishedOpts, draftOpt]
})

const activeOption = computed(
  () => versionOptions.value.find((o) => o.key === selectedVersionKey.value) ?? versionOptions.value[0] ?? null,
)

async function loadVersionsForWorkspace(wsId: string): Promise<void> {
  if (!wsId) {
    versions.value = []
    selectedVersionKey.value = DRAFT_OPTION_KEY
    return
  }
  loadingVersions.value = true
  try {
    const list = await studioApi.listVersions(wsId)
    versions.value = list
    const preferred =
      list.find((v) => v.isActive && v.syncStatus === 'SYNCED') ??
      list.find((v) => v.isActive) ??
      list[0]
    selectedVersionKey.value = preferred ? preferred.id : DRAFT_OPTION_KEY
  } catch {
    versions.value = []
    selectedVersionKey.value = DRAFT_OPTION_KEY
  } finally {
    loadingVersions.value = false
  }
}

watch(
  () => props.workspaces,
  (list) => {
    if (list.length === 0) {
      selectedWorkspaceId.value = ''
      return
    }
    if (!list.some((w) => w.id === selectedWorkspaceId.value)) {
      selectedWorkspaceId.value = list[0].id
    }
  },
)

watch(
  selectedWorkspaceId,
  (wsId) => {
    void loadVersionsForWorkspace(wsId)
  },
  { immediate: true },
)

function handleConfirm(): void {
  if (!selectedWorkspaceId.value || !activeOption.value || props.creating) return
  emit('confirm', {
    workspaceId: selectedWorkspaceId.value,
    mode: activeOption.value.mode,
    versionId: activeOption.value.versionId,
    versionLabel: activeOption.value.versionLabel,
  })
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="modal-card panel" role="dialog" aria-modal="true" aria-label="New Ask Data Session">
        <header class="modal-head">
          <div>
            <p class="eyebrow">Ask Data</p>
            <h2>New Session</h2>
          </div>
          <button type="button" class="close-btn" aria-label="Close" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <form class="modal-body" @submit.prevent="handleConfirm">
          <label class="field">
            <span><Layers :size="12" /> Ontology Workspace *</span>
            <select v-model="selectedWorkspaceId" required>
              <option v-if="workspaces.length === 0" value="">No workspaces available</option>
              <option v-for="ws in workspaces" :key="ws.id" :value="ws.id">
                {{ ws.name }}
              </option>
            </select>
          </label>

          <div class="field">
            <span>
              <Database :size="12" />
              Version (Published &amp; Draft) *
              <Loader2 v-if="loadingVersions" :size="12" class="spin inline-spin" />
            </span>

            <div class="version-options" role="radiogroup" aria-label="Select ontology version">
              <button
                v-for="opt in versionOptions"
                :key="opt.key"
                type="button"
                role="radio"
                class="version-opt"
                :class="{
                  'is-selected': selectedVersionKey === opt.key,
                  'is-draft': opt.mode === 'draft',
                }"
                :aria-checked="selectedVersionKey === opt.key"
                @click="selectedVersionKey = opt.key"
              >
                <div class="version-opt__top">
                  <div class="version-opt__title">
                    <Sparkles v-if="opt.mode === 'draft'" :size="13" />
                    <Database v-else :size="13" />
                    <strong>{{ opt.versionLabel }}</strong>
                  </div>
                  <span
                    class="version-badge"
                    :class="opt.mode === 'published' ? 'version-badge--pub' : 'version-badge--draft'"
                  >
                    {{ opt.badge }}
                  </span>
                </div>
                <p class="version-opt__sub">{{ opt.subtitle }}</p>
              </button>
            </div>
          </div>

          <footer class="modal-foot">
            <button type="button" class="btn-cancel" :disabled="creating" @click="emit('close')">
              Cancel
            </button>
            <button
              type="submit"
              class="btn-primary start-session-btn"
              :disabled="creating || !selectedWorkspaceId || !activeOption"
            >
              <Loader2 v-if="creating" :size="14" class="spin" />
              <MessageSquarePlus v-else :size="14" />
              Start Session
            </button>
          </footer>
        </form>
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
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(4px);
}

.modal-card {
  width: min(500px, 100%);
  overflow: hidden;
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--border);
}

.modal-head h2 {
  margin-top: 2px;
  font-size: 16px;
  font-weight: 700;
}

.close-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.close-btn:hover {
  background: var(--surface-muted);
}

.modal-body {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 650;
  color: var(--text-secondary);
}

.inline-spin {
  margin-left: 4px;
  color: var(--accent);
}

.field select {
  height: 38px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: #fff;
  font-size: 13px;
  font-weight: 600;
}

.version-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 260px;
  overflow-y: auto;
}

.version-opt {
  padding: 10px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: #fff;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.version-opt:hover {
  border-color: #a5b4fc;
}

.version-opt.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.version-opt__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.version-opt__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text);
}

.version-badge {
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
}

.version-badge--pub {
  background: #ecfeff;
  color: #0e7490;
}

.version-badge--draft {
  background: #eef2ff;
  color: #4338ca;
}

.version-opt__sub {
  font-size: 11.5px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.btn-cancel {
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
</style>
