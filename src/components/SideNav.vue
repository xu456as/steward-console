<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Bot,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  Settings,
  SlidersHorizontal,
  Users,
} from 'lucide-vue-next'
import DataAgentSettingsModal from '@/components/ontology/DataAgentSettingsModal.vue'
import WorkspaceFormModal from '@/components/ontology/WorkspaceFormModal.vue'
import { useOntologyStore } from '@/stores/ontology'
import type { CreateWorkspaceInput } from '@shared'

const STORAGE_KEY = 'steward-console:sidebar-collapsed'

const route = useRoute()
const router = useRouter()
const ontologyStore = useOntologyStore()

type NavSection = 'domains' | 'agents' | 'connectors'

const section = computed<NavSection>(() => {
  if (route.name === 'domain' || route.name === 'ontologies-home') return 'domains'
  if (route.name === 'task') return 'agents'
  return 'connectors'
})

onMounted(() => {
  if (!ontologyStore.workspacesLoaded && !ontologyStore.workspacesLoading) {
    void ontologyStore.loadWorkspaces()
  }
})

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

const collapsed = ref(readInitialCollapsed())
const domainsCollapsed = ref(false)

function toggleDomainsSection(): void {
  domainsCollapsed.value = !domainsCollapsed.value
}

watch(collapsed, (value) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
  } catch {
    // Ignore storage failures (private browsing or full quota).
  }
})

function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
}

function isDomainActive(workspaceId: string): boolean {
  return route.name === 'domain' && route.params.workspaceId === workspaceId
}

const isConnectorsActive = computed(() => route.name === 'connectors')

const showAddDomainModal = ref(false)
const savingDomain = ref(false)
const domainFormError = ref<string | null>(null)
const showSettingsMenu = ref(false)
const showDataAgentSettings = ref(false)
const settingsMenuRef = ref<HTMLElement | null>(null)

function handleOutsideClick(event: MouseEvent): void {
  if (!showSettingsMenu.value) return
  const target = event.target as Node | null
  if (settingsMenuRef.value && target && !settingsMenuRef.value.contains(target)) {
    showSettingsMenu.value = false
  }
}

onMounted(() => {
  window.addEventListener('mousedown', handleOutsideClick)
})

onBeforeUnmount(() => {
  window.removeEventListener('mousedown', handleOutsideClick)
})

function openDataAgentSettings(): void {
  showSettingsMenu.value = false
  showDataAgentSettings.value = true
}

function goOpenMetadataSettings(): void {
  showSettingsMenu.value = false
  void router.push('/openmetadata')
}

function openAddDomainModal(): void {
  if (collapsed.value) return
  domainFormError.value = null
  showAddDomainModal.value = true
}

function closeAddDomainModal(): void {
  if (savingDomain.value) return
  showAddDomainModal.value = false
}

async function handleCreateDomain(input: CreateWorkspaceInput): Promise<void> {
  if (savingDomain.value) return
  savingDomain.value = true
  domainFormError.value = null
  try {
    const created = await ontologyStore.createWorkspace(input)
    showAddDomainModal.value = false
    await router.push({ name: 'domain', params: { workspaceId: created.id } })
  } catch (error) {
    domainFormError.value = error instanceof Error ? error.message : 'Failed to create ontology workspace.'
  } finally {
    savingDomain.value = false
  }
}
</script>

<template>
  <aside class="side-nav" :class="{ 'is-collapsed': collapsed }" aria-label="Secondary navigation">
    <div class="side-nav__top">
      <span v-if="!collapsed" class="side-nav__eyebrow">Workspace</span>
      <button
        type="button"
        class="collapse-btn"
        :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        :aria-expanded="!collapsed"
        aria-controls="side-nav-sections"
        :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
        @click="toggleCollapsed"
      >
        <PanelLeftOpen v-if="collapsed" :size="17" />
        <PanelLeftClose v-else :size="17" />
      </button>
    </div>

    <div id="side-nav-sections" class="side-nav__sections">
      <template v-if="section === 'domains'">
        <section class="nav-section" aria-labelledby="nav-domains-label">
          <div
            id="nav-domains-label"
            class="nav-section__header"
            :title="collapsed ? 'Ontologies' : undefined"
          >
            <button
              type="button"
              class="nav-section__toggle"
              :aria-expanded="!domainsCollapsed"
              aria-controls="nav-domains-list"
              @click="toggleDomainsSection"
            >
              <Users :size="15" class="nav-section__icon" />
              <span class="nav-section__label">Ontologies</span>
              <ChevronDown
                :size="13"
                class="nav-section__chevron"
                :class="{ 'is-collapsed': domainsCollapsed }"
                aria-hidden="true"
              />
            </button>
            <span class="nav-section__meta">
              <span v-if="!ontologyStore.workspacesLoading" class="nav-section__count">{{ ontologyStore.workspaces.length }}</span>
              <button
                v-if="!collapsed"
                type="button"
                class="nav-section__add"
                aria-label="Add ontology"
                title="Add ontology workspace"
                @click="openAddDomainModal"
              >
                <Plus :size="14" :stroke-width="2.4" />
              </button>
            </span>
          </div>
          <nav
            v-show="!domainsCollapsed"
            id="nav-domains-list"
            class="nav-list"
            aria-label="Ontologies"
          >
            <template v-if="ontologyStore.workspacesLoading && !ontologyStore.workspacesLoaded">
              <span class="nav-skeleton skeleton"></span>
              <span class="nav-skeleton skeleton"></span>
            </template>
            <template v-else>
              <RouterLink
                v-for="ws in ontologyStore.workspaces"
                :key="ws.id"
                :to="`/ontologies/${ws.id}`"
                class="nav-item"
                :class="{ 'is-active': isDomainActive(ws.id) }"
                :aria-current="isDomainActive(ws.id) ? 'page' : undefined"
                :aria-label="collapsed ? ws.name : undefined"
                :title="collapsed ? ws.name : undefined"
              >
                <span class="nav-item__icon nav-item__icon--domain" aria-hidden="true">
                  {{ ws.name.charAt(0).toUpperCase() }}
                </span>
                <span class="nav-item__label">{{ ws.name }}</span>
              </RouterLink>
              <p v-if="ontologyStore.workspaces.length === 0" class="nav-empty">
                No workspaces yet — click + to create one
              </p>
            </template>
          </nav>
        </section>
      </template>

      <template v-else-if="section === 'agents'">
        <nav class="nav-list" aria-label="NL2SQL Sandbox">
          <RouterLink
            to="/agents"
            class="nav-item"
            :class="{ 'is-active': route.name === 'task' }"
            :aria-current="route.name === 'task' ? 'page' : undefined"
            :aria-label="collapsed ? 'NL2SQL Sandbox' : undefined"
            :title="collapsed ? 'NL2SQL Sandbox' : undefined"
          >
            <span class="nav-item__icon" aria-hidden="true">
              <Bot :size="16" :stroke-width="2" />
            </span>
            <span class="nav-item__label">NL2SQL Sandbox</span>
          </RouterLink>
        </nav>
      </template>

      <template v-else>
        <nav class="nav-list" aria-label="OpenMetadata">
          <RouterLink
            to="/openmetadata"
            class="nav-item nav-item--connectors"
            :class="{ 'is-active': isConnectorsActive }"
            :aria-current="isConnectorsActive ? 'page' : undefined"
            :aria-label="collapsed ? 'OpenMetadata' : undefined"
            :title="collapsed ? 'OpenMetadata' : undefined"
          >
            <span class="nav-item__icon nav-item__icon--connector" aria-hidden="true">
              <Plug :size="17" :stroke-width="2" />
            </span>
            <span class="nav-item__label">OpenMetadata</span>
          </RouterLink>
        </nav>
      </template>
    </div>

    <div ref="settingsMenuRef" class="side-nav__footer">
      <div v-if="showSettingsMenu" class="settings-popover panel" role="menu" aria-label="Settings">
        <p class="settings-popover__title">Settings</p>
        <button
          type="button"
          class="settings-item"
          role="menuitem"
          @click="openDataAgentSettings"
        >
          <span class="settings-item__icon">
            <SlidersHorizontal :size="14" />
          </span>
          <span class="settings-item__copy">
            <strong>DataAgent Runtime</strong>
            <small>Service URL, model &amp; plugins</small>
          </span>
        </button>
        <button
          type="button"
          class="settings-item"
          role="menuitem"
          @click="goOpenMetadataSettings"
        >
          <span class="settings-item__icon settings-item__icon--om">
            <Plug :size="14" />
          </span>
          <span class="settings-item__copy">
            <strong>OpenMetadata</strong>
            <small>Catalog URL &amp; Bot JWT</small>
          </span>
        </button>
      </div>

      <button
        type="button"
        class="nav-item settings-trigger"
        :class="{ 'is-active': showSettingsMenu }"
        :aria-expanded="showSettingsMenu"
        :aria-label="collapsed ? 'Settings' : undefined"
        :title="collapsed ? 'Settings' : 'Configure DataAgent & OpenMetadata'"
        @click="showSettingsMenu = !showSettingsMenu"
      >
        <span class="nav-item__icon" aria-hidden="true">
          <Settings :size="16" :stroke-width="2" />
        </span>
        <span class="nav-item__label">Settings</span>
      </button>
    </div>

    <WorkspaceFormModal
      v-if="showAddDomainModal"
      mode="create"
      :saving="savingDomain"
      :error="domainFormError"
      @close="closeAddDomainModal"
      @submit="handleCreateDomain"
    />

    <DataAgentSettingsModal
      v-if="showDataAgentSettings"
      @close="showDataAgentSettings = false"
    />
  </aside>
</template>

<style scoped>
.side-nav {
  --sidebar-expanded: 240px;
  --sidebar-collapsed: 68px;
  position: relative;
  width: var(--sidebar-expanded);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 10px 12px;
  background: linear-gradient(180deg, #ffffff 0%, #fbfcfe 100%);
  border-right: 1px solid var(--border);
  overflow: visible;
  transition:
    width 0.24s cubic-bezier(0.4, 0, 0.2, 1),
    padding 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

.side-nav.is-collapsed {
  width: var(--sidebar-collapsed);
  padding-left: 10px;
  padding-right: 10px;
}

.side-nav__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 30px;
  padding: 0 6px;
  margin-bottom: 10px;
  flex-shrink: 0;
}

.side-nav.is-collapsed .side-nav__top {
  justify-content: center;
  padding: 0;
}

.side-nav__eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--text-subtle);
  white-space: nowrap;
}

.collapse-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--text-muted);
  flex-shrink: 0;
  transition:
    background 0.16s ease,
    color 0.16s ease,
    transform 0.16s ease;
}

.collapse-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.collapse-btn:active {
  transform: scale(0.94);
}

.side-nav__sections {
  display: flex;
  flex-direction: column;
  gap: 14px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.side-nav__footer {
  position: relative;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.settings-trigger {
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.settings-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  z-index: 40;
  width: 224px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: #ffffff;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  box-shadow: 0 14px 32px -12px rgba(15, 23, 42, 0.22);
}

.settings-popover__title {
  padding: 4px 8px 5px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-subtle);
}

.settings-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease;
}

.settings-item:hover {
  background: var(--surface-soft);
}

.settings-item__icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  flex-shrink: 0;
}

.settings-item__icon--om {
  background: #ecfeff;
  color: #0891b2;
}

.settings-item__copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.settings-item__copy strong {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text);
}

.settings-item__copy small {
  font-size: 10.5px;
  color: var(--text-muted);
}

.nav-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-section__header {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  margin-bottom: 2px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #8b95a7;
  white-space: nowrap;
}

.nav-section__header--agent {
  height: 38px;
  padding: 0 8px;
  margin-bottom: 4px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: #f8f9fc;
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  letter-spacing: -0.005em;
  text-transform: none;
}

.nav-section__toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  text-align: left;
  cursor: pointer;
  transition: color 0.15s ease;
}

.nav-section__toggle:hover {
  color: #5b667a;
}

.nav-section__header--agent .nav-section__toggle:hover {
  color: var(--accent-strong);
}

.nav-section__icon {
  flex-shrink: 0;
}

.agent-icon {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  flex-shrink: 0;
}

.agent-icon--briefing {
  background: linear-gradient(135deg, #eef2ff 0%, #f5f3ff 100%);
  color: #6d5ce7;
}

.nav-section__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-section__chevron {
  flex-shrink: 0;
  color: #a3adbd;
  transition: transform 0.18s ease;
}

.nav-section__chevron.is-collapsed {
  transform: rotate(-90deg);
}

.nav-section__count {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 21px;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: #f0f3f8;
  color: #7a8599;
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0;
}

.nav-section__header--agent .nav-section__count {
  background: #ffffff;
  border: 1px solid var(--border);
}

.nav-section__meta {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.nav-section__meta .nav-section__count {
  margin-left: 0;
}

.nav-section__add {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-subtle);
  flex-shrink: 0;
  transition:
    background 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.nav-section__add:hover {
  background: var(--accent-soft);
  border-color: #c7d2fe;
  color: var(--accent-strong);
}

.side-nav.is-collapsed .nav-section__header {
  justify-content: center;
  padding: 0;
}

.side-nav.is-collapsed .nav-section__header--agent {
  height: 38px;
  padding: 0;
}

.side-nav.is-collapsed .nav-section__label,
.side-nav.is-collapsed .nav-section__count,
.side-nav.is-collapsed .nav-section__meta,
.side-nav.is-collapsed .nav-section__chevron {
  display: none;
}

.side-nav.is-collapsed .nav-section__toggle {
  justify-content: center;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-list--cases {
  margin-left: 12px;
  padding-left: 10px;
  border-left: 1px solid var(--border);
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 37px;
  padding: 0 9px;
  border-radius: 11px;
  color: #4b576a;
  font-size: 13.5px;
  font-weight: 560;
  white-space: nowrap;
  transition:
    background 0.16s ease,
    color 0.16s ease,
    box-shadow 0.16s ease,
    gap 0.24s ease;
}

.nav-item--case {
  height: 34px;
  font-size: 12.5px;
}

.nav-item:hover {
  background: #f4f6fb;
  color: var(--text);
}

.nav-item.is-active {
  background: linear-gradient(135deg, #eef2ff 0%, #f5f3ff 100%);
  color: var(--accent-strong);
  font-weight: 650;
  box-shadow:
    inset 0 0 0 1px #dfe5ff,
    0 6px 14px -10px rgba(79, 70, 229, 0.45);
}

.nav-item.is-active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 11px;
  bottom: 11px;
  width: 3px;
  border-radius: 0 4px 4px 0;
  background: linear-gradient(180deg, #6366f1, #8b5cf6);
}

.nav-item--case.is-active::before {
  top: 9px;
  bottom: 9px;
}

.nav-item__icon {
  display: grid;
  place-items: center;
  width: 25px;
  height: 25px;
  border-radius: 8px;
  flex-shrink: 0;
  color: var(--text-muted);
  transition:
    color 0.16s ease,
    background 0.16s ease,
    box-shadow 0.16s ease;
}

.nav-item--case .nav-item__icon {
  width: 23px;
  height: 23px;
  border-radius: 7px;
}

.nav-item:hover .nav-item__icon {
  color: var(--text-secondary);
}

.nav-item.is-active .nav-item__icon {
  color: var(--accent);
}

.nav-item__icon--briefing {
  color: var(--accent);
  background: rgba(79, 70, 229, 0.08);
}

.nav-item.is-active .nav-item__icon--briefing {
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(79, 70, 229, 0.18);
}

.nav-item__icon--domain {
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 700;
}

.nav-item.is-active .nav-item__icon--domain {
  background: var(--accent);
  color: #ffffff;
  box-shadow: 0 4px 10px rgba(79, 70, 229, 0.28);
}

.nav-item__icon--connector {
  background: #ecfeff;
  color: #0891b2;
}

.nav-item:hover .nav-item__icon--connector {
  color: #0e7490;
}

.nav-item.is-active .nav-item__icon--connector {
  background: #ffffff;
  color: #0891b2;
  box-shadow: 0 2px 6px rgba(79, 70, 229, 0.18);
}

.nav-item__label {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 176px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 1;
  transition:
    opacity 0.14s ease,
    max-width 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

.side-nav.is-collapsed .nav-item {
  justify-content: center;
  padding: 0;
  height: 38px;
  gap: 0;
}

.side-nav.is-collapsed .nav-list--cases {
  margin-left: 0;
  padding-left: 0;
  border-left: none;
}

.side-nav.is-collapsed .nav-item.is-active::before {
  display: none;
}

.side-nav.is-collapsed .nav-item__label {
  max-width: 0;
  opacity: 0;
  pointer-events: none;
}

.nav-skeleton {
  height: 42px;
  border-radius: 12px;
}

.side-nav.is-collapsed .nav-skeleton {
  width: 44px;
  height: 44px;
  margin: 0 auto;
  border-radius: 12px;
}

.nav-empty {
  padding: 4px 8px;
  font-size: 12.5px;
  color: var(--text-subtle);
}

@media (max-width: 1024px) {
  .side-nav,
  .side-nav.is-collapsed {
    width: 100%;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 12px 20px;
    padding: 12px 16px;
    border-right: none;
    border-bottom: 1px solid var(--border);
    overflow: visible;
    transition: none;
  }

  .side-nav__top {
    display: none;
  }

  .side-nav__footer {
    margin-top: 0;
    padding-top: 0;
    border-top: none;
  }

  .settings-popover {
    top: calc(100% + 6px);
    bottom: auto;
    left: auto;
    right: 0;
  }

  .side-nav__sections {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 10px 20px;
  }

  .nav-section {
    flex: 1 1 240px;
  }

  .nav-section__header,
  .side-nav.is-collapsed .nav-section__header {
    justify-content: flex-start;
    padding: 0 8px;
    margin-bottom: 4px;
  }

  .nav-section__header--agent,
  .side-nav.is-collapsed .nav-section__header--agent {
    padding: 0 8px;
    height: 38px;
  }

  .side-nav.is-collapsed .nav-section__label {
    display: inline;
  }

  .side-nav.is-collapsed .nav-section__count {
    display: inline-flex;
  }

  .side-nav.is-collapsed .nav-section__chevron {
    display: block;
  }

  .side-nav.is-collapsed .nav-section__toggle {
    justify-content: flex-start;
  }

  .nav-list {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 6px;
  }

  .nav-list--cases,
  .side-nav.is-collapsed .nav-list--cases {
    margin-left: 0;
    padding-left: 0;
    border-left: none;
  }

  .side-nav.is-collapsed .nav-item {
    justify-content: flex-start;
    width: auto;
    height: 36px;
    padding: 0 12px;
    gap: 8px;
  }

  .side-nav.is-collapsed .nav-item.is-active::before {
    display: block;
  }

  .side-nav.is-collapsed .nav-item__label {
    max-width: 176px;
    opacity: 1;
  }

  .nav-skeleton,
  .side-nav.is-collapsed .nav-skeleton {
    width: 112px;
    height: 38px;
    margin: 0;
    border-radius: 10px;
  }
}
</style>
