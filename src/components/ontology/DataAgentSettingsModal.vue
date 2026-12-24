<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { AlertCircle, Bot, CheckCircle2, Loader2, Save, Sparkles, X } from 'lucide-vue-next'
import { studioApi } from '@/api/studioApi'
import type { DataAgentConfigResponse, DataAgentTestResult } from '@shared'

const emit = defineEmits<{
  close: []
}>()

const config = ref<DataAgentConfigResponse | null>(null)
const baseUrl = ref('http://127.0.0.1:8790')
const authToken = ref('')
const timeoutSeconds = ref(180)
const saving = ref(false)
const testing = ref(false)
const error = ref<string | null>(null)
const testResult = ref<DataAgentTestResult | null>(null)

async function load(): Promise<void> {
  try {
    const cfg = await studioApi.getDataAgentConfig()
    config.value = cfg
    if (cfg.baseUrl) baseUrl.value = cfg.baseUrl
    if (cfg.timeoutMs) timeoutSeconds.value = Math.round(cfg.timeoutMs / 1000)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load DataAgent config.'
  }
}

async function handleSave(): Promise<void> {
  saving.value = true
  error.value = null
  try {
    config.value = await studioApi.saveDataAgentConfig({
      baseUrl: baseUrl.value,
      authToken: authToken.value.trim() || undefined,
      timeoutMs: Math.max(5, Math.min(600, Number(timeoutSeconds.value) || 180)) * 1000,
    })
    authToken.value = ''
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to save DataAgent config.'
  } finally {
    saving.value = false
  }
}

async function handleTest(): Promise<void> {
  testing.value = true
  error.value = null
  testResult.value = null
  try {
    await handleSave()
    testResult.value = await studioApi.testDataAgentConnection()
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Connectivity check failed.'
  } finally {
    testing.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="da-modal panel" role="dialog" aria-modal="true">
        <header class="modal-head">
          <div>
            <p class="eyebrow"><Bot :size="12" /> DataAgent Runtime</p>
            <h2>DataAgent Connection &amp; Plugin Status</h2>
          </div>
          <button type="button" class="close-btn" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <form class="modal-body" @submit.prevent="handleSave">
          <label class="field">
            <span>DataAgent Service URL *</span>
            <input v-model="baseUrl" required placeholder="http://127.0.0.1:8790" />
            <small class="hint">
              Start DataAgent with <code>dataagent serve --config examples/steward-console.yaml</code>
            </small>
          </label>

          <label class="field">
            <span>
              Bearer Auth Token (Optional)
              <em v-if="config?.hasAuthToken" class="saved-tag">
                Saved ({{ config.maskedAuthToken }})
              </em>
            </span>
            <input
              v-model="authToken"
              type="password"
              :placeholder="
                config?.hasAuthToken
                  ? 'Leave blank to keep stored token'
                  : 'Optional reverse-proxy / A2A bearer token'
              "
              autocomplete="new-password"
            />
          </label>

          <label class="field">
            <span>Run Timeout (seconds)</span>
            <input v-model.number="timeoutSeconds" type="number" min="5" max="600" />
          </label>

          <div v-if="config?.lastAgentInfo" class="runtime-card">
            <div class="runtime-row">
              <span>Engine</span>
              <strong :class="config.lastAgentInfo.ready ? 'status-ok' : 'status-warn'">
                {{ config.lastAgentInfo.ready ? 'Ready' : 'Unavailable' }}
              </strong>
            </div>
            <div v-if="config.lastAgentInfo.model" class="runtime-row">
              <span>Model</span>
              <code>{{ config.lastAgentInfo.model }}</code>
            </div>
            <div class="runtime-row">
              <span>Plugins</span>
              <div class="plugin-list">
                <span
                  v-for="p in config.lastAgentInfo.plugins"
                  :key="p"
                  class="plugin-pill"
                  :class="{ 'is-highlight': p === 'steward-console' }"
                >
                  {{ p }}
                </span>
                <span v-if="config.lastAgentInfo.plugins.length === 0" class="muted">None</span>
              </div>
            </div>
          </div>

          <p v-if="error" class="banner banner--err">
            <AlertCircle :size="14" /> {{ error }}
          </p>
          <p
            v-if="testResult"
            class="banner"
            :class="testResult.ok ? 'banner--ok' : 'banner--err'"
          >
            <component :is="testResult.ok ? CheckCircle2 : AlertCircle" :size="14" />
            {{ testResult.message }}
          </p>

          <footer class="modal-foot">
            <button
              type="button"
              class="btn-sec"
              :disabled="testing || !baseUrl.trim()"
              @click="handleTest"
            >
              <Loader2 v-if="testing" :size="14" class="spin" />
              <Sparkles v-else :size="14" />
              Test DataAgent
            </button>
            <button type="submit" class="btn-primary" :disabled="saving">
              <Loader2 v-if="saving" :size="14" class="spin" />
              <Save v-else :size="14" />
              Save Settings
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
  z-index: 70;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(4px);
}

.da-modal {
  width: min(500px, 100%);
  background: var(--surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
}

.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent-strong);
}

.modal-head h2 {
  font-size: 16px;
  font-weight: 700;
  margin-top: 2px;
}

.close-btn {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-muted);
}

.close-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.field input {
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
}

.hint {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-muted);
}

.hint code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--surface-muted);
}

.saved-tag {
  margin-left: 6px;
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--success);
}

.runtime-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-soft);
  font-size: 12px;
}

.runtime-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.runtime-row > span {
  color: var(--text-muted);
}

.status-ok {
  color: var(--success);
}

.status-warn {
  color: #b45309;
}

.plugin-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
}

.plugin-pill {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-muted);
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.plugin-pill.is-highlight {
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 650;
}

.muted {
  color: var(--text-muted);
}

.banner {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 1.45;
}

.banner--ok {
  background: var(--success-soft);
  color: var(--success);
}

.banner--err {
  background: #fef2f2;
  color: var(--danger);
}

.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.btn-sec,
.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  font-weight: 650;
}

.btn-sec {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
}

.btn-primary {
  background: var(--accent);
  color: #fff;
}

.btn-sec:disabled,
.btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
