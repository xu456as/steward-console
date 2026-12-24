<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Rocket,
  X,
} from 'lucide-vue-next'
import type { CreateVersionInput, PrePublishValidationReport, ValidationIssue } from '@shared'

const props = defineProps<{
  validation: PrePublishValidationReport | null
  loading: boolean
  publishing: boolean
  error: string | null
}>()

const emit = defineEmits<{
  close: []
  refresh: []
  publish: [input: CreateVersionInput]
  jumpToIssue: [issue: ValidationIssue]
}>()

const releaseNotes = ref('')
const operatorName = ref('Data Steward')
const confirmWarnings = ref(false)
const syncToOpenMetadata = ref(false)

function handlePublish(): void {
  if (!props.validation?.canPublish || props.publishing) return
  if (props.validation.requiresWarningConfirmation && !confirmWarnings.value) return
  emit('publish', {
    releaseNotes: releaseNotes.value.trim(),
    operatorName: operatorName.value.trim() || 'Data Steward',
    confirmWarnings: confirmWarnings.value,
    syncToOpenMetadata: syncToOpenMetadata.value,
  })
}

onMounted(() => {
  emit('refresh')
})
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="publish-modal panel" role="dialog" aria-modal="true">
        <header class="modal-head">
          <div>
            <p class="eyebrow">Pre-Publish Validation Gate</p>
            <h2>Freeze Atomic Ontology Version</h2>
          </div>
          <button type="button" class="close-btn" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <div class="modal-body">
          <div v-if="loading && !validation" class="state-row">
            <Loader2 :size="16" class="spin" />
            Running two-tier validation gate &amp; SQL checks…
          </div>

          <template v-else-if="validation">
            <!-- Blocking Errors -->
            <section v-if="validation.blockingErrors.length > 0" class="tier tier--error">
              <h3 class="tier-head">
                <AlertCircle :size="15" />
                Blocking Errors ({{ validation.blockingErrors.length }}) — Must be zero to publish
              </h3>
              <ul class="issue-list">
                <li v-for="err in validation.blockingErrors" :key="err.id" class="issue-item">
                  <div>
                    <strong>{{ err.entityName }}</strong>
                    <code class="issue-code">{{ err.code }}</code>
                    <p>{{ err.message }}</p>
                  </div>
                  <button
                    type="button"
                    class="jump-btn"
                    @click="emit('jumpToIssue', err)"
                  >
                    Inspect <ArrowUpRight :size="12" />
                  </button>
                </li>
              </ul>
            </section>

            <div v-else class="tier tier--ok">
              <CheckCircle2 :size="15" />
              <strong>All blocking validation checks passed cleanly!</strong>
            </div>

            <!-- Non-blocking Warnings -->
            <section v-if="validation.warnings.length > 0" class="tier tier--warn">
              <h3 class="tier-head">
                <AlertTriangle :size="15" />
                Non-blocking Warnings ({{ validation.warnings.length }})
              </h3>
              <ul class="issue-list">
                <li v-for="w in validation.warnings" :key="w.id" class="issue-item">
                  <div>
                    <strong>{{ w.entityName }}</strong>
                    <code class="issue-code">{{ w.code }}</code>
                    <p>{{ w.message }}</p>
                  </div>
                </li>
              </ul>
              <label class="confirm-check">
                <input v-model="confirmWarnings" type="checkbox" />
                <span>I acknowledge these warnings and want to seal this release snapshot.</span>
              </label>
            </section>

            <!-- Release Metadata Form -->
            <div class="release-form">
              <label class="field">
                <span>Operator Identity</span>
                <input v-model="operatorName" placeholder="Data Steward" />
              </label>
              <label class="field">
                <span>Release Notes</span>
                <textarea
                  v-model="releaseNotes"
                  rows="2"
                  placeholder="Summary of semantic and physical binding updates in this release"
                ></textarea>
              </label>
              <label class="confirm-check">
                <input v-model="syncToOpenMetadata" type="checkbox" />
                <span>Immediately project &amp; sync this release to OpenMetadata</span>
              </label>
            </div>
          </template>

          <p v-if="error" class="err-banner" role="alert">{{ error }}</p>
        </div>

        <footer class="modal-foot">
          <button type="button" class="btn-sec" @click="emit('close')">Cancel</button>
          <button
            type="button"
            class="btn-primary"
            :disabled="
              publishing ||
              !validation?.canPublish ||
              (validation.requiresWarningConfirmation && !confirmWarnings)
            "
            @click="handlePublish"
          >
            <Loader2 v-if="publishing" :size="14" class="spin" />
            <Rocket v-else :size="14" />
            Freeze &amp; Publish Version
          </button>
        </footer>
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
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(4px);
}

.publish-modal {
  width: min(640px, 100%);
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
}

.modal-head h2 {
  font-size: 16px;
  font-weight: 700;
}

.close-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
}

.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.state-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 20px;
  color: var(--text-muted);
}

.tier {
  padding: 10px 12px;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tier--error {
  background: var(--danger-soft);
  border: 1px solid #fecaca;
  color: #991b1b;
}

.tier--warn {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
}

.tier--ok {
  flex-direction: row;
  align-items: center;
  background: var(--success-soft);
  border: 1px solid #a7f3d0;
  color: #065f46;
  font-size: 12.5px;
}

.tier-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
}

.issue-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.issue-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
}

.issue-item p {
  margin-top: 2px;
  font-size: 11.5px;
}

.issue-code {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.08);
  font-family: var(--font-mono);
  font-size: 10px;
}

.jump-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border: 1px solid currentColor;
  border-radius: 6px;
  background: transparent;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.confirm-check {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.release-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field span {
  font-size: 12px;
  font-weight: 650;
  color: var(--text-secondary);
}

.field input,
.field textarea {
  padding: 7px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  font-size: 12.5px;
}

.err-banner {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 12px;
}

.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--border);
  background: var(--surface-soft);
}

.btn-sec {
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: #fff;
  font-size: 13px;
  font-weight: 600;
}
</style>
