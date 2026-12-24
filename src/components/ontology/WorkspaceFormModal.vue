<script setup lang="ts">
import { ref, watch } from 'vue'
import { Loader2, Save, X } from 'lucide-vue-next'
import type { CreateWorkspaceInput } from '@shared'

const props = withDefaults(
  defineProps<{
    initialName?: string
    initialDescription?: string
    initialDomainFqn?: string | null
    mode?: 'create' | 'edit'
    saving?: boolean
    error?: string | null
  }>(),
  {
    initialName: '',
    initialDescription: '',
    initialDomainFqn: null,
    mode: 'create',
    saving: false,
    error: null,
  },
)

const emit = defineEmits<{
  close: []
  submit: [input: CreateWorkspaceInput]
}>()

const name = ref(props.initialName)
const description = ref(props.initialDescription)

watch(
  () => [props.initialName, props.initialDescription],
  () => {
    name.value = props.initialName
    description.value = props.initialDescription
  },
)

function handleSubmit(): void {
  if (!name.value.trim() || props.saving) return
  emit('submit', {
    name: name.value.trim(),
    description: description.value.trim(),
    primaryDomainFqn: props.initialDomainFqn ?? null,
  })
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="modal-card panel" role="dialog" aria-modal="true">
        <header class="modal-head">
          <div>
            <p class="eyebrow">Ontology Workspace</p>
            <h2>{{ mode === 'create' ? 'New Ontology Workspace' : 'Edit Ontology Workspace' }}</h2>
          </div>
          <button type="button" class="close-btn" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <form class="modal-body" @submit.prevent="handleSubmit">
          <label class="field">
            <span>Workspace Name *</span>
            <input
              v-model="name"
              required
              placeholder="e.g. Retail Lending Ontology"
              autofocus
            />
          </label>
          <label class="field">
            <span>Business Description</span>
            <textarea
              v-model="description"
              rows="3"
              placeholder="Scope of business concepts, relationships, and NL2SQL use cases"
            ></textarea>
          </label>

          <p v-if="error" class="form-error" role="alert">{{ error }}</p>

          <footer class="modal-foot">
            <button type="button" class="btn-cancel" :disabled="saving" @click="emit('close')">
              Cancel
            </button>
            <button type="submit" class="btn-primary" :disabled="saving || !name.trim()">
              <Loader2 v-if="saving" :size="14" class="spin" />
              <Save v-else :size="14" />
              {{ mode === 'create' ? 'Create Workspace' : 'Save Changes' }}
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
  width: min(480px, 100%);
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
}

.close-btn:hover {
  background: var(--surface-muted);
}

.modal-body {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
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
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  font-size: 13px;
}

.form-error {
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
}
</style>
