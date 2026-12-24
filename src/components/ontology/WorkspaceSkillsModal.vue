<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Download,
  FileText,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import { parseSkillMarkdown, type WorkspaceSkill } from '@shared'

const SKILL_TEMPLATE = `# Domain Modeling Skill

## 1. Entity & Naming Conventions
- Use business-facing singular nouns for Object Type displayName (e.g., Loan, Borrower, Repayment).
- Use snake_case English identifiers for apiName.

## 2. Physical Binding & Join Rules
- Prefer primary keys and explicit foreign keys when defining Link Types.
- For status/category columns, document low-cardinality enum values and business meanings.

## 3. Metrics & Business Filters
- Express reusable KPI formulas as Metrics with explicit unit and granularity.
- Separate standard business segments (e.g., active, overdue, cancelled) into Business Filters.
`

const props = withDefaults(
  defineProps<{
    workspaceName: string
    skills?: WorkspaceSkill[]
    saving?: boolean
    error?: string | null
  }>(),
  {
    skills: () => [],
    saving: false,
    error: null,
  },
)

const emit = defineEmits<{
  close: []
  save: [skills: WorkspaceSkill[]]
}>()

function cloneSkills(list: readonly WorkspaceSkill[] | undefined | null): WorkspaceSkill[] {
  return (list ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    content: s.content,
    enabled: s.enabled,
    sourceFilename: s.sourceFilename ?? null,
    updatedAt: s.updatedAt ?? '',
  }))
}

const draftSkills = ref<WorkspaceSkill[]>(cloneSkills(props.skills))
const selectedSkillId = ref<string | null>(draftSkills.value[0]?.id ?? null)
const localError = ref<string | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

watch(
  () => props.skills,
  (next) => {
    draftSkills.value = cloneSkills(next)
    if (!draftSkills.value.some((s) => s.id === selectedSkillId.value)) {
      selectedSkillId.value = draftSkills.value[0]?.id ?? null
    }
  },
)

const selectedSkill = computed(
  () => draftSkills.value.find((s) => s.id === selectedSkillId.value) ?? null,
)

const enabledCount = computed(() => draftSkills.value.filter((s) => s.enabled).length)

function createSkillId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `skill_${rand}`
}

function addNewSkill(): void {
  localError.value = null
  const now = new Date().toISOString()
  const skill: WorkspaceSkill = {
    id: createSkillId(),
    name: `Modeling Skill ${draftSkills.value.length + 1}`,
    description: '',
    content: '',
    enabled: true,
    sourceFilename: null,
    updatedAt: now,
  }
  draftSkills.value.push(skill)
  selectedSkillId.value = skill.id
}

function triggerFileImport(): void {
  localError.value = null
  fileInputRef.value?.click()
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length === 0) return

  localError.value = null
  const now = new Date().toISOString()
  let lastImportedId: string | null = null

  for (const file of files) {
    try {
      const rawText = await file.text()
      if (!rawText.trim()) {
        localError.value = `File "${file.name}" is empty and was skipped.`
        continue
      }
      const parsed = parseSkillMarkdown(rawText, file.name)
      const skill: WorkspaceSkill = {
        id: createSkillId(),
        name: parsed.name,
        description: parsed.description,
        content: parsed.content,
        enabled: true,
        sourceFilename: parsed.sourceFilename,
        updatedAt: now,
      }
      draftSkills.value.push(skill)
      lastImportedId = skill.id
    } catch {
      localError.value = `Failed to read "${file.name}".`
    }
  }

  if (lastImportedId) {
    selectedSkillId.value = lastImportedId
  }
}

function removeSkill(id: string): void {
  localError.value = null
  const idx = draftSkills.value.findIndex((s) => s.id === id)
  if (idx < 0) return
  draftSkills.value.splice(idx, 1)
  if (selectedSkillId.value === id) {
    selectedSkillId.value = draftSkills.value[Math.max(0, idx - 1)]?.id ?? null
  }
}

function moveSkill(idx: number, delta: -1 | 1): void {
  const target = idx + delta
  if (target < 0 || target >= draftSkills.value.length) return
  const [item] = draftSkills.value.splice(idx, 1)
  draftSkills.value.splice(target, 0, item)
}

function insertTemplate(): void {
  if (!selectedSkill.value) return
  if (!selectedSkill.value.content.trim()) {
    selectedSkill.value.content = SKILL_TEMPLATE
  } else {
    selectedSkill.value.content = `${selectedSkill.value.content.trimEnd()}\n\n${SKILL_TEMPLATE}`
  }
}

function exportSelectedSkill(): void {
  const skill = selectedSkill.value
  if (!skill) return
  const frontmatter = [
    '---',
    `name: ${skill.name.trim() || 'modeling-skill'}`,
    ...(skill.description.trim() ? [`description: ${skill.description.trim()}`] : []),
    '---',
    '',
    skill.content.trim(),
    '',
  ].join('\n')

  const slug =
    skill.name
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'skill'
  const blob = new Blob([frontmatter], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${slug}.md`
  link.click()
  URL.revokeObjectURL(url)
}

function handleSave(): void {
  if (props.saving) return
  localError.value = null

  for (const skill of draftSkills.value) {
    if (!skill.name.trim()) {
      selectedSkillId.value = skill.id
      localError.value = 'Every skill must have a non-empty name.'
      return
    }
    if (!skill.content.trim()) {
      selectedSkillId.value = skill.id
      localError.value = `Skill "${skill.name.trim()}" requires Markdown content.`
      return
    }
  }

  const now = new Date().toISOString()
  const cleaned: WorkspaceSkill[] = draftSkills.value.map((s) => ({
    ...s,
    name: s.name.trim(),
    description: s.description.trim(),
    content: s.content.trim(),
    sourceFilename: s.sourceFilename?.trim() || null,
    updatedAt: now,
  }))
  emit('save', cleaned)
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @mousedown.self="emit('close')">
      <div class="skills-modal panel" role="dialog" aria-modal="true" aria-label="Workspace Modeling Skills">
        <header class="modal-head">
          <div>
            <p class="eyebrow"><BookOpen :size="12" /> Workspace Skills · {{ workspaceName }}</p>
            <h2>Modeling Skills</h2>
            <p class="modal-sub">
              Enabled skills are automatically loaded into Schema Inferring, Cluster Draft, and Top-down refine turns
              (prompt + DataAgent context).
            </p>
          </div>
          <button type="button" class="close-btn" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <div class="skills-body">
          <!-- Left: Skill List -->
          <aside class="skills-sidebar">
            <div class="sidebar-actions">
              <button type="button" class="btn-add" @click="addNewSkill">
                <Plus :size="13" />
                New Skill
              </button>
              <button type="button" class="btn-import" @click="triggerFileImport">
                <Upload :size="13" />
                Import .md
              </button>
              <input
                ref="fileInputRef"
                type="file"
                accept=".md,.markdown,.txt"
                multiple
                class="hidden-file-input"
                @change="handleFileChange"
              />
            </div>

            <div v-if="draftSkills.length === 0" class="empty-list">
              <FileText :size="20" class="empty-list__icon" />
              <p>No skills configured yet.</p>
              <small>Create a new skill or import a <code>SKILL.md</code> / <code>.md</code> file.</small>
            </div>

            <div v-else class="skill-list">
              <div
                v-for="(skill, idx) in draftSkills"
                :key="skill.id"
                class="skill-row"
                :class="{
                  'is-selected': skill.id === selectedSkillId,
                  'is-disabled': !skill.enabled,
                }"
                @click="selectedSkillId = skill.id"
              >
                <div class="skill-row__top">
                  <label class="toggle-wrap" @click.stop>
                    <input
                      v-model="skill.enabled"
                      type="checkbox"
                      :aria-label="`Enable skill ${skill.name}`"
                    />
                    <span class="toggle-track"></span>
                  </label>
                  <div class="skill-row__meta">
                    <strong class="skill-row__name">{{ skill.name || 'Untitled Skill' }}</strong>
                    <span v-if="skill.description" class="skill-row__desc">{{ skill.description }}</span>
                    <span v-else-if="skill.sourceFilename" class="skill-row__file">
                      {{ skill.sourceFilename }}
                    </span>
                  </div>
                </div>
                <div class="skill-row__actions" @click.stop>
                  <button
                    type="button"
                    class="mini-btn"
                    title="Move up"
                    :disabled="idx === 0"
                    @click="moveSkill(idx, -1)"
                  >
                    <ArrowUp :size="11" />
                  </button>
                  <button
                    type="button"
                    class="mini-btn"
                    title="Move down"
                    :disabled="idx === draftSkills.length - 1"
                    @click="moveSkill(idx, 1)"
                  >
                    <ArrowDown :size="11" />
                  </button>
                  <button
                    type="button"
                    class="mini-btn mini-btn--danger"
                    title="Delete skill"
                    @click="removeSkill(skill.id)"
                  >
                    <Trash2 :size="11" />
                  </button>
                </div>
              </div>
            </div>
          </aside>

          <!-- Right: Skill Editor -->
          <div class="skills-editor">
            <div v-if="!selectedSkill" class="editor-empty">
              <BookOpen :size="24" class="editor-empty__icon" />
              <h3>Select or Create a Modeling Skill</h3>
              <p>
                Skills capture workspace-specific business conventions, naming rules, entity split
                patterns, and SQL binding guidelines in Markdown.
              </p>
              <div class="editor-empty__btns">
                <button type="button" class="btn-primary-sm" @click="addNewSkill">
                  <Plus :size="13" />
                  Create Skill
                </button>
                <button type="button" class="btn-sec-sm" @click="triggerFileImport">
                  <Upload :size="13" />
                  Import .md / SKILL.md
                </button>
              </div>
            </div>

            <div v-else class="editor-form">
              <div class="editor-row">
                <label class="field field--grow">
                  <span>Skill Name *</span>
                  <input
                    v-model="selectedSkill.name"
                    placeholder="e.g. Retail Lending Modeling Conventions"
                  />
                </label>
                <label class="enabled-check">
                  <input v-model="selectedSkill.enabled" type="checkbox" />
                  <span>Enabled during modeling</span>
                </label>
              </div>

              <label class="field">
                <span>Short Description (Optional)</span>
                <input
                  v-model="selectedSkill.description"
                  placeholder="When and how this skill should guide ontology modeling"
                />
              </label>

              <div class="field field--content">
                <div class="content-head">
                  <span>
                    Skill Instructions (Markdown) *
                    <em v-if="selectedSkill.sourceFilename" class="source-tag">
                      from {{ selectedSkill.sourceFilename }}
                    </em>
                  </span>
                  <div class="content-tools">
                    <button type="button" class="link-btn" @click="insertTemplate">
                      <Sparkles :size="11" />
                      Insert Template
                    </button>
                    <button
                      type="button"
                      class="link-btn"
                      :disabled="!selectedSkill.content.trim()"
                      @click="exportSelectedSkill"
                    >
                      <Download :size="11" />
                      Export .md
                    </button>
                  </div>
                </div>
                <textarea
                  v-model="selectedSkill.content"
                  class="markdown-input"
                  rows="13"
                  placeholder="# Domain Modeling Rules&#10;- Define naming conventions, entity boundaries, join key preferences, and KPI formulas..."
                ></textarea>
              </div>
            </div>
          </div>
        </div>

        <p v-if="localError || error" class="banner banner--err" role="alert">
          <AlertCircle :size="14" />
          {{ localError || error }}
        </p>

        <footer class="modal-foot">
          <span class="foot-summary">
            {{ enabledCount }} of {{ draftSkills.length }} skill(s) enabled for modeling
          </span>
          <div class="foot-actions">
            <button type="button" class="btn-sec" :disabled="saving" @click="emit('close')">
              Cancel
            </button>
            <button type="button" class="btn-primary" :disabled="saving" @click="handleSave">
              <Loader2 v-if="saving" :size="14" class="spin" />
              <Save v-else :size="14" />
              Save Skills
            </button>
          </div>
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
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(4px);
}

.skills-modal {
  width: min(900px, 100%);
  max-height: min(86vh, 720px);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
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

.modal-sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.close-btn {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
}

.close-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.skills-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 270px 1fr;
  overflow: hidden;
}

.skills-sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--border);
  background: var(--surface-soft);
}

.sidebar-actions {
  display: flex;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
}

.btn-add,
.btn-import {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  font-size: 11.5px;
  font-weight: 650;
}

.btn-add {
  border: none;
  background: var(--accent);
  color: #fff;
}

.btn-import {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text-secondary);
}

.btn-import:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.hidden-file-input {
  display: none;
}

.empty-list {
  margin: auto;
  padding: 24px 16px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-list__icon {
  color: var(--accent);
  opacity: 0.7;
}

.empty-list code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--surface-muted);
}

.skill-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.skill-row {
  padding: 8px 9px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.skill-row:hover {
  border-color: #c7d2fe;
}

.skill-row.is-selected {
  border-color: var(--accent);
  background: #f5f7ff;
}

.skill-row.is-disabled {
  opacity: 0.65;
}

.skill-row__top {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.toggle-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  margin-top: 2px;
  cursor: pointer;
  flex-shrink: 0;
}

.toggle-wrap input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-track {
  width: 28px;
  height: 16px;
  border-radius: 999px;
  background: #cbd5e1;
  position: relative;
  transition: background 0.15s ease;
}

.toggle-track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s ease;
}

.toggle-wrap input:checked + .toggle-track {
  background: var(--accent);
}

.toggle-wrap input:checked + .toggle-track::after {
  transform: translateX(12px);
}

.skill-row__meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.skill-row__name {
  font-size: 12px;
  font-weight: 650;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-row__desc,
.skill-row__file {
  font-size: 10.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-row__file {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.skill-row__actions {
  display: flex;
  justify-content: flex-end;
  gap: 3px;
}

.mini-btn {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--text-muted);
}

.mini-btn:hover:not(:disabled) {
  background: var(--surface-muted);
  color: var(--text);
}

.mini-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.mini-btn--danger:hover:not(:disabled) {
  background: var(--danger-soft);
  color: var(--danger);
}

.skills-editor {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 18px;
}

.editor-empty {
  margin: auto;
  max-width: 360px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 12.5px;
}

.editor-empty__icon {
  color: var(--accent);
}

.editor-empty h3 {
  font-size: 15px;
  color: var(--text);
}

.editor-empty__btns {
  display: flex;
  gap: 8px;
  margin-top: 6px;
}

.btn-primary-sm,
.btn-sec-sm {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 650;
}

.btn-primary-sm {
  border: none;
  background: var(--accent);
  color: #fff;
}

.btn-sec-sm {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
}

.editor-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}

.editor-row {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.field--grow {
  flex: 1;
  min-width: 220px;
}

.field--content {
  flex: 1;
  min-height: 0;
}

.field input,
.markdown-input {
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
}

.enabled-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-soft);
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  cursor: pointer;
}

.content-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.source-tag {
  margin-left: 6px;
  font-style: normal;
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.content-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.link-btn:hover:not(:disabled) {
  border-color: #c7d2fe;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.link-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.markdown-input {
  flex: 1;
  min-height: 220px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
}

.banner {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 18px 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
}

.banner--err {
  background: #fef2f2;
  color: var(--danger);
}

.modal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-top: 1px solid var(--border);
  background: var(--surface-soft);
}

.foot-summary {
  font-size: 12px;
  color: var(--text-muted);
  font-weight: 550;
}

.foot-actions {
  display: flex;
  gap: 8px;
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
  border: none;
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

@media (max-width: 720px) {
  .skills-body {
    grid-template-columns: 1fr;
    grid-template-rows: 200px 1fr;
  }

  .skills-sidebar {
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}
</style>
