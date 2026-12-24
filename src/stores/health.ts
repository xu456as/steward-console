import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { HealthCheckResponse } from '@shared'
import { studioApi } from '@/api/studioApi'

export type ConnectionState = 'checking' | 'connected' | 'degraded' | 'offline'

export const useHealthStore = defineStore('health', () => {
  const health = ref<HealthCheckResponse | null>(null)
  const checking = ref(false)
  const error = ref<string | null>(null)
  const lastCheckedAt = ref<string | null>(null)

  let pollTimer: ReturnType<typeof setInterval> | null = null

  const state = computed<ConnectionState>(() => {
    if (checking.value && !health.value && !error.value) return 'checking'
    if (error.value) return 'offline'
    if (!health.value) return 'checking'
    if (health.value.status === 'ok' && health.value.database.connected) return 'connected'
    return 'degraded'
  })

  const statusLabel = computed(() => {
    if (state.value === 'checking') return 'Connecting…'
    if (state.value === 'connected' && health.value) {
      const dialectLabel = health.value.database.dialect === 'postgres' ? 'PostgreSQL' : 'SQLite'
      return `Live · ${dialectLabel}`
    }
    if (state.value === 'degraded') return 'Database Error'
    return 'Backend Offline'
  })

  const statusDetail = computed(() => {
    if (state.value === 'connected' && health.value) {
      return `API v${health.value.version} · ${health.value.database.dialect.toUpperCase()} schema v${health.value.database.schemaVersion} · ${health.value.database.latencyMs}ms`
    }
    if (state.value === 'degraded' && health.value) {
      return health.value.database.error ?? 'Backend reached, but relational database check failed.'
    }
    if (error.value) {
      return error.value
    }
    return 'Checking backend and database connectivity…'
  })

  async function checkHealth(): Promise<void> {
    if (checking.value) return
    checking.value = true
    try {
      const result = await studioApi.getHealth()
      health.value = result
      error.value = result.database.connected
        ? null
        : (result.database.error ?? 'Database connection unhealthy.')
    } catch (err) {
      health.value = null
      error.value =
        err instanceof Error
          ? err.message
          : 'Unable to reach the Steward Console backend API.'
    } finally {
      lastCheckedAt.value = new Date().toISOString()
      checking.value = false
    }
  }

  function startPolling(intervalMs = 30000): void {
    void checkHealth()
    if (pollTimer !== null) return
    pollTimer = setInterval(() => {
      void checkHealth()
    }, intervalMs)
  }

  function stopPolling(): void {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  return {
    health,
    checking,
    error,
    lastCheckedAt,
    state,
    statusLabel,
    statusDetail,
    checkHealth,
    startPolling,
    stopPolling,
  }
})
