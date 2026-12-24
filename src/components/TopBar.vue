<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Loader2, Plug, RotateCw, ShieldCheck, Sparkles, Users } from 'lucide-vue-next'
import { useHealthStore } from '@/stores/health'

const route = useRoute()
const healthStore = useHealthStore()

const isAskDataPage = computed(() => route.name === 'task')

const brandTitle = computed(() => (isAskDataPage.value ? 'Ask Data' : 'Steward Console'))
const brandSubtitle = computed(() =>
  isAskDataPage.value ? 'Conversational Data Analytics' : 'Ontology Modeling Studio',
)

const navItems = computed(() => [
  {
    key: 'ontologies',
    label: 'Ontologies',
    to: '/ontologies',
    icon: Users,
  },
  {
    key: 'openmetadata',
    label: 'OpenMetadata',
    to: '/openmetadata',
    icon: Plug,
  },
])

const activeSection = computed(() => {
  if (route.name === 'domain' || route.name === 'ontologies-home') return 'ontologies'
  if (route.name === 'task') return 'agents'
  return 'openmetadata'
})

const isHealthy = computed(() => healthStore.state === 'connected')
const isChecking = computed(() => healthStore.state === 'checking')
const isUnhealthy = computed(
  () => healthStore.state === 'offline' || healthStore.state === 'degraded',
)

function retryHealthCheck(): void {
  void healthStore.checkHealth()
}
</script>

<template>
  <header class="topbar">
    <div class="topbar__brand">
      <span class="brand-mark" aria-hidden="true">
        <Sparkles v-if="isAskDataPage" :size="19" :stroke-width="2.2" />
        <ShieldCheck v-else :size="19" :stroke-width="2.2" />
      </span>
      <span class="brand-copy">
        <span class="brand-name">{{ brandTitle }}</span>
        <span class="brand-sub">{{ brandSubtitle }}</span>
      </span>
    </div>

    <nav v-if="!isAskDataPage" class="topnav" aria-label="Primary">
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        class="topnav__item"
        :class="{ 'is-active': activeSection === item.key }"
        :aria-current="activeSection === item.key ? 'page' : undefined"
      >
        <component :is="item.icon" :size="16" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <button
      type="button"
      class="topbar__status"
      :class="{
        'is-connected': isHealthy,
        'is-checking': isChecking,
        'is-error': isUnhealthy,
      }"
      :title="healthStore.statusDetail"
      :aria-label="`${healthStore.statusLabel}: ${healthStore.statusDetail}`"
      @click="retryHealthCheck"
    >
      <Loader2 v-if="healthStore.checking" :size="12" class="spin" aria-hidden="true" />
      <span v-else class="status-dot" aria-hidden="true"></span>
      <span>{{ healthStore.statusLabel }}</span>
      <span v-if="isUnhealthy" class="status-retry">
        <RotateCw :size="11" aria-hidden="true" />
        Retry
      </span>
    </button>
  </header>
</template>

<style scoped>
.topbar {
  position: relative;
  z-index: 20;
  display: flex;
  align-items: stretch;
  gap: 28px;
  height: 64px;
  padding: 0 24px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(22px) saturate(160%);
  border-bottom: 1px solid rgba(226, 232, 240, 0.9);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.8),
    0 8px 28px -24px rgba(15, 23, 42, 0.32);
  flex-shrink: 0;
}

.topbar__brand {
  align-self: center;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-shrink: 0;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 48%, #8b5cf6 100%);
  color: #fff;
  flex-shrink: 0;
  box-shadow:
    0 10px 22px -8px rgba(79, 70, 229, 0.55),
    0 2px 4px rgba(79, 70, 229, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
}

.brand-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.brand-name {
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.2;
  color: var(--text);
  white-space: nowrap;
}

.brand-sub {
  font-size: 10.5px;
  font-weight: 550;
  letter-spacing: 0.02em;
  line-height: 1.2;
  color: var(--text-subtle);
  white-space: nowrap;
}

.topnav {
  display: flex;
  align-items: stretch;
  gap: 4px;
  height: 100%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.topnav::-webkit-scrollbar {
  display: none;
}

.topnav__item {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 100%;
  padding: 0 18px;
  color: #667085;
  font-size: 14px;
  font-weight: 550;
  letter-spacing: -0.01em;
  white-space: nowrap;
  flex-shrink: 0;
  transition: color 0.18s ease;
}

.topnav__item svg {
  color: #98a2b3;
  transition:
    color 0.18s ease,
    transform 0.18s ease;
}

.topnav__item:hover {
  color: var(--text);
}

.topnav__item:hover svg {
  color: var(--text-secondary);
}

.topnav__item.is-active {
  color: var(--accent-strong);
  font-weight: 650;
}

.topnav__item.is-active svg {
  color: var(--accent);
  transform: translateY(-0.5px);
}

.topnav__item::after {
  content: '';
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 0;
  height: 2.5px;
  border-radius: 3px 3px 0 0;
  background: linear-gradient(90deg, #4f46e5 0%, #7c3aed 100%);
  box-shadow: 0 -1px 10px rgba(99, 102, 241, 0.45);
  opacity: 0;
  transform: scaleX(0.55);
  transform-origin: center;
  transition:
    opacity 0.2s ease,
    transform 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

.topnav__item.is-active::after {
  opacity: 1;
  transform: scaleX(1);
}

.topbar__status {
  align-self: center;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 12px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.88);
  color: var(--text-muted);
  border: 1px solid var(--border-strong);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: 0.005em;
  white-space: nowrap;
  flex-shrink: 0;
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
  transition:
    background 0.16s ease,
    border-color 0.16s ease,
    color 0.16s ease;
}

.topbar__status.is-connected {
  background: var(--success-soft);
  color: var(--success);
  border-color: #a7f3d0;
}

.topbar__status.is-checking {
  background: var(--surface-soft);
  color: var(--text-muted);
  border-color: var(--border-strong);
}

.topbar__status.is-error {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: #fecaca;
}

.topbar__status.is-error:hover {
  background: #fee2e2;
  border-color: #fca5a5;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 18%, transparent);
}

.status-retry {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 2px;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: rgba(220, 38, 38, 0.12);
  font-size: 10.5px;
  font-weight: 700;
}

@media (max-width: 900px) {
  .topbar {
    gap: 12px;
    padding: 0 14px;
  }

  .brand-sub,
  .brand-name {
    display: none;
  }

  .topnav {
    flex: 1 1 auto;
  }
}

@media (max-width: 640px) {
  .topbar__status {
    padding: 4px 8px;
    font-size: 10.5px;
  }

  .topnav__item {
    padding: 0 12px;
  }
}
</style>
