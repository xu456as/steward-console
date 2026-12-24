<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { RotateCw } from 'lucide-vue-next'
import TopBar from '@/components/TopBar.vue'
import SideNav from '@/components/SideNav.vue'
import { useConsoleStore } from '@/stores/console'
import { useHealthStore } from '@/stores/health'

const route = useRoute()
const store = useConsoleStore()
const healthStore = useHealthStore()
const showSideNav = computed(() => route.name !== 'task')

onMounted(() => {
  healthStore.startPolling()
  void store.init()
})

onBeforeUnmount(() => {
  healthStore.stopPolling()
})

function retryInit() {
  void healthStore.checkHealth()
  void store.init()
}
</script>

<template>
  <div class="app-shell">
    <TopBar />
    <div class="app-body">
      <SideNav v-if="showSideNav" />
      <main class="app-main">
        <div v-if="store.initError" class="init-error panel" role="alert">
          <p class="init-error__title">Unable to load the workspace</p>
          <p class="init-error__message">{{ store.initError }}</p>
          <button type="button" class="init-error__retry" @click="retryInit">
            <RotateCw :size="15" />
            Retry
          </button>
        </div>
        <router-view v-else />
      </main>
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-height: 0;
}

.app-body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.app-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  padding: 18px 20px 20px;
  overflow: hidden;
}

.init-error {
  margin: auto;
  padding: 32px 40px;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}

.init-error__title {
  font-size: 16px;
  font-weight: 650;
}

.init-error__message {
  color: var(--text-muted);
  font-size: 13px;
}

.init-error__retry {
  margin-top: 8px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  transition: background 0.18s ease;
}

.init-error__retry:hover {
  background: var(--accent-strong);
}

@media (max-width: 1024px) {
  .app-shell {
    height: auto;
    min-height: 100vh;
  }

  .app-body {
    flex-direction: column;
  }

  .app-main {
    padding: 14px 14px 18px;
    overflow: visible;
  }
}
</style>
