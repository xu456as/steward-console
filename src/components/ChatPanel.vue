<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertCircle,
  AtSign,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plug,
  Send,
  ShieldCheck,
  User,
} from 'lucide-vue-next'
import { useConsoleStore } from '@/stores/console'
import type { ConnectorMetadata, TaskDetail } from '@/types'

type MentionCategory = 'connector'

interface MentionState {
  start: number
  end: number
  query: string
  category: MentionCategory | null
}

interface ReferenceChip {
  key: string
  category: MentionCategory
  id: string
  name: string
  meta: string
}

const mentionCategories: Array<{
  key: MentionCategory
  title: string
  description: string
  icon: typeof Plug
}> = [
  {
    key: 'connector',
    title: 'OpenMetadata',
    description: 'Published metadata catalog entries',
    icon: Plug,
  },
]

const props = defineProps<{
  task: TaskDetail
}>()

const store = useConsoleStore()
const editorHasContent = ref(false)
const scrollEl = ref<HTMLElement | null>(null)
const editorEl = ref<HTMLElement | null>(null)
const mentionListEl = ref<HTMLElement | null>(null)
const mention = ref<MentionState | null>(null)
const activeIndex = ref(0)

let blurTimer: number | undefined

const sending = computed(() => Boolean(store.sendingTaskIds[props.task.summary.id]))
const sendError = computed(() => store.sendErrors[props.task.summary.id] ?? null)
const canSend = computed(() => editorHasContent.value && !sending.value)

const publishedConnectors = computed(() =>
  store.connectors.filter((connector) => connector.published),
)

const filteredCategories = computed(() => {
  const state = mention.value
  if (!state || state.category) return []
  const query = state.query.trim().toLowerCase()
  if (!query) return mentionCategories
  return mentionCategories.filter(
    (category) =>
      category.title.toLowerCase().includes(query) ||
      category.description.toLowerCase().includes(query),
  )
})

const filteredMentionConnectors = computed(() => {
  const state = mention.value
  if (!state || state.category !== 'connector') return []
  const query = state.query.trim().toLowerCase()
  if (!query) return publishedConnectors.value
  return publishedConnectors.value.filter(
    (connector) =>
      connector.name.toLowerCase().includes(query) ||
      connector.id.toLowerCase().includes(query) ||
      connector.domain.toLowerCase().includes(query) ||
      connector.subDomain.toLowerCase().includes(query),
  )
})

const mentionOpen = computed(() => mention.value !== null)
const mentionLoading = computed(() => {
  const category = mention.value?.category
  if (category === 'connector') return store.connectorsLoading && !store.connectorsLoaded
  return false
})
const mentionLoadError = computed(() => {
  const category = mention.value?.category
  if (category === 'connector' && !store.connectorsLoaded) return store.connectorsError
  return null
})
const mentionOptionCount = computed(() => {
  const state = mention.value
  if (!state) return 0
  if (!state.category) return filteredCategories.value.length
  return filteredMentionConnectors.value.length
})
const activeMentionOptionId = computed(() => {
  const state = mention.value
  if (!state) return undefined
  if (!state.category) {
    const category = filteredCategories.value[activeIndex.value]
    return category ? `mention-category-${category.key}` : undefined
  }
  const connector = filteredMentionConnectors.value[activeIndex.value]
  return connector ? `mention-option-${connector.id}` : undefined
})

interface MessagePart {
  type: 'text' | 'link'
  text: string
  href?: string
}

function linkifyParts(content: string): MessagePart[] {
  const parts: MessagePart[] = []
  const pattern = /(https?:\/\/[^\s]+)/g
  let lastIndex = 0
  for (const match of content.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > lastIndex) {
      parts.push({ type: 'text', text: content.slice(lastIndex, index) })
    }
    parts.push({ type: 'link', text: match[0], href: match[0] })
    lastIndex = index + match[0].length
  }
  if (lastIndex < content.length) {
    parts.push({ type: 'text', text: content.slice(lastIndex) })
  }
  return parts.length > 0 ? parts : [{ type: 'text', text: content }]
}

async function scrollToBottom(): Promise<void> {
  await nextTick()
  const el = scrollEl.value
  if (el) el.scrollTop = el.scrollHeight
}

function ensureMentionData(category?: MentionCategory): void {
  if (!category || category === 'connector') {
    if (!store.connectorsLoaded && !store.connectorsLoading) {
      void store.ensureConnectors()
    }
  }
}

function retryMentionLoad(): void {
  void store.ensureConnectors(true)
}

/* Rich-text editor helpers */
function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  if (el.classList.contains('reference-chip')) {
    const name = el.dataset.refName ?? ''
    const id = el.dataset.refId ?? ''
    return `@OpenMetadata "${name}" (${id})`
  }
  if (el.tagName === 'BR') return '\n'
  return Array.from(el.childNodes).map(serializeNode).join('')
}

function serializeEditorContent(editor: HTMLElement): string {
  return Array.from(editor.childNodes).map(serializeNode).join('')
}

function serializeFragment(fragment: DocumentFragment): string {
  return Array.from(fragment.childNodes).map(serializeNode).join('')
}

function getTextBeforeCaret(editor: HTMLElement): string {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount || !selection.anchorNode) return ''
  if (!editor.contains(selection.anchorNode)) return ''
  const range = document.createRange()
  range.setStart(editor, 0)
  range.setEnd(selection.anchorNode, selection.anchorOffset)
  return serializeFragment(range.cloneContents())
}

function updateEditorState(): void {
  const editor = editorEl.value
  if (!editor) return
  editorHasContent.value = serializeEditorContent(editor).trim().length > 0
}

function getCaretTextPosition(editor: HTMLElement): { node: Text; offset: number } | null {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount || !selection.anchorNode) return null
  const { anchorNode, anchorOffset } = selection
  if (!editor.contains(anchorNode)) return null
  if (anchorNode.nodeType === Node.TEXT_NODE) {
    return { node: anchorNode as Text, offset: anchorOffset }
  }
  if (anchorNode.nodeType === Node.ELEMENT_NODE && anchorOffset > 0) {
    const previous = anchorNode.childNodes[anchorOffset - 1]
    if (previous?.nodeType === Node.TEXT_NODE) {
      return { node: previous as Text, offset: previous.textContent?.length ?? 0 }
    }
  }
  return null
}

function deleteCharsBeforeCaret(editor: HTMLElement, count: number): void {
  if (count <= 0) return
  const position = getCaretTextPosition(editor)
  if (!position) return
  const start = position.offset - count
  if (start < 0) return
  const range = document.createRange()
  range.setStart(position.node, start)
  range.setEnd(position.node, position.offset)
  range.deleteContents()
  const collapsed = document.createRange()
  collapsed.setStart(position.node, start)
  collapsed.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(collapsed)
}

function insertTextAtCaret(text: string): void {
  const selection = window.getSelection()
  if (!selection || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  const after = document.createRange()
  after.setStart(node, node.data.length)
  after.collapse(true)
  selection.removeAllRanges()
  selection.addRange(after)
}

function createChipElement(reference: ReferenceChip): HTMLSpanElement {
  const chip = document.createElement('span')
  chip.className = `reference-chip reference-chip--${reference.category}`
  chip.contentEditable = 'false'
  chip.dataset.refKey = reference.key
  chip.dataset.refCategory = reference.category
  chip.dataset.refId = reference.id
  chip.dataset.refName = reference.name
  chip.title = `${reference.name} · ${reference.meta}`

  const name = document.createElement('span')
  name.className = 'reference-chip__name'
  name.textContent = reference.name

  const id = document.createElement('code')
  id.className = 'reference-chip__id'
  id.textContent = reference.id

  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'reference-chip__remove'
  remove.contentEditable = 'false'
  remove.setAttribute('aria-label', `Remove reference ${reference.name}`)
  remove.textContent = '×'

  chip.append(name, id, remove)
  return chip
}

function currentMentionSnapshot(category: MentionCategory | null): MentionState | null {
  const editor = editorEl.value
  if (!editor) return null
  const before = getTextBeforeCaret(editor)
  const atIndex = before.lastIndexOf('@')
  if (atIndex === -1) return null
  return {
    start: atIndex,
    end: before.length,
    query: before.slice(atIndex + 1),
    category,
  }
}

function syncMentionState(editor: HTMLElement): void {
  const before = getTextBeforeCaret(editor)
  const atIndex = before.lastIndexOf('@')

  if (atIndex === -1) {
    mention.value = null
    return
  }

  const charBefore = atIndex > 0 ? before[atIndex - 1] : ''
  if (charBefore && !/[\s\uFFFC]/.test(charBefore)) {
    mention.value = null
    return
  }

  const query = before.slice(atIndex + 1)
  if (/[\s\uFFFC]/.test(query)) {
    mention.value = null
    return
  }

  const previous = mention.value
  const wasOpen = previous !== null
  const category = previous && previous.start === atIndex ? previous.category : null
  mention.value = { start: atIndex, end: before.length, query, category }

  if (!wasOpen) {
    activeIndex.value = 0
    ensureMentionData()
  }
}

function replaceMentionTokenWith(text: string): boolean {
  const editor = editorEl.value
  const state = mention.value
  if (!editor || !state) return false
  deleteCharsBeforeCaret(editor, 1 + state.query.length)
  insertTextAtCaret(text)
  editor.focus()
  return true
}

function handleInput(): void {
  updateEditorState()
  const editor = editorEl.value
  if (editor) syncMentionState(editor)
}

function handleEditorClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  const removeButton = target?.closest('.reference-chip__remove')
  if (removeButton) {
    event.preventDefault()
    event.stopPropagation()
    removeButton.closest('.reference-chip')?.remove()
    updateEditorState()
    editorEl.value?.focus()
    return
  }
  const editor = editorEl.value
  if (editor) syncMentionState(editor)
}

function handleBlur(): void {
  if (blurTimer) window.clearTimeout(blurTimer)
  blurTimer = window.setTimeout(() => {
    mention.value = null
  }, 120)
}

function chooseCategory(category: MentionCategory): void {
  if (!replaceMentionTokenWith('@')) return
  mention.value = currentMentionSnapshot(category)
  activeIndex.value = 0
  ensureMentionData(category)
}

function backToCategories(): void {
  const editor = editorEl.value
  const state = mention.value
  if (!editor || !state || !state.category) return
  if (!replaceMentionTokenWith('@')) return
  mention.value = currentMentionSnapshot(null)
  activeIndex.value = 0
}

function insertReference(reference: ReferenceChip): void {
  const editor = editorEl.value
  const state = mention.value
  if (!editor || !state) return
  deleteCharsBeforeCaret(editor, 1 + state.query.length)

  const selection = window.getSelection()
  if (!selection || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  const chip = createChipElement(reference)
  range.insertNode(chip)

  const spacer = document.createTextNode('')
  chip.parentNode?.insertBefore(spacer, chip.nextSibling)
  const after = document.createRange()
  after.setStart(spacer, 0)
  after.collapse(true)
  selection.removeAllRanges()
  selection.addRange(after)

  editor.focus()
  mention.value = null
  activeIndex.value = 0
  updateEditorState()
}

function selectConnector(connector: ConnectorMetadata): void {
  insertReference({
    key: `connector:${connector.id}`,
    category: 'connector',
    id: connector.id,
    name: connector.name,
    meta: `${connector.domain} / ${connector.subDomain}`,
  })
}

function confirmActiveMention(): void {
  const state = mention.value
  if (!state) return
  if (!state.category) {
    const category = filteredCategories.value[activeIndex.value]
    if (category) chooseCategory(category.key)
    return
  }
  const connector = filteredMentionConnectors.value[activeIndex.value]
  if (connector) selectConnector(connector)
}

async function handleSend(): Promise<void> {
  if (!canSend.value) return
  const editor = editorEl.value
  const content = editor ? serializeEditorContent(editor).trim() : ''
  if (!content) return

  if (editor) editor.innerHTML = ''
  editorHasContent.value = false
  mention.value = null
  activeIndex.value = 0
  await nextTick()
  await store.sendMessage(props.task.summary.id, content)
}

function handleKeydown(event: KeyboardEvent): void {
  if (mention.value) {
    const count = mentionOptionCount.value
    if (event.key === 'ArrowDown' && count > 0) {
      event.preventDefault()
      activeIndex.value = (activeIndex.value + 1) % count
      return
    }
    if (event.key === 'ArrowUp' && count > 0) {
      event.preventDefault()
      activeIndex.value = (activeIndex.value - 1 + count) % count
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      mention.value = null
      activeIndex.value = 0
      return
    }
    if (
      mention.value.category &&
      mention.value.query === '' &&
      (event.key === 'Backspace' || event.key === 'ArrowLeft')
    ) {
      event.preventDefault()
      backToCategories()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      if (count > 0) confirmActiveMention()
      return
    }
    if (event.key === 'Tab' && count > 0) {
      event.preventDefault()
      confirmActiveMention()
      return
    }
  }

  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    if (event.shiftKey) {
      mention.value = null
      insertTextAtCaret('\n')
      updateEditorState()
    } else {
      void handleSend()
    }
  }
}

watch(
  () => [props.task.messages.length, sending.value],
  () => {
    void scrollToBottom()
  },
)

watch(
  () => [mention.value?.query, mention.value?.category],
  () => {
    activeIndex.value = 0
  },
)

watch(mentionOptionCount, (count) => {
  if (activeIndex.value >= count) {
    activeIndex.value = 0
  }
})

watch(activeIndex, async (index) => {
  await nextTick()
  const item = mentionListEl.value?.querySelectorAll<HTMLElement>('.mention-item')[index]
  item?.scrollIntoView({ block: 'nearest' })
})

watch(
  () => props.task.summary.id,
  () => {
    if (editorEl.value) editorEl.value.innerHTML = ''
    editorHasContent.value = false
    mention.value = null
    activeIndex.value = 0
    void scrollToBottom()
  },
)

onMounted(() => {
  void scrollToBottom()
})

onBeforeUnmount(() => {
  if (blurTimer) window.clearTimeout(blurTimer)
})
</script>

<template>
  <div class="chat-panel panel">
    <div ref="scrollEl" class="chat-scroll" role="log" aria-live="polite">
      <div
        v-for="message in task.messages"
        :key="message.id"
        class="message"
        :class="`message--${message.role}`"
      >
        <div class="message__meta">
          <span class="avatar" :class="`avatar--${message.role}`" aria-hidden="true">
            <ShieldCheck v-if="message.role === 'agent'" :size="13" :stroke-width="2.2" />
            <User v-else :size="13" :stroke-width="2.2" />
          </span>
          <span class="message__role">{{ message.role }}</span>
        </div>
        <div class="message__bubble">
          <template v-for="(part, index) in linkifyParts(message.content)" :key="index">
            <a
              v-if="part.type === 'link'"
              :href="part.href"
              class="message__link"
              target="_blank"
              rel="noopener noreferrer"
            >{{ part.text }}</a>
            <template v-else>{{ part.text }}</template>
          </template>
        </div>
      </div>

      <div v-if="sending" class="message message--agent" aria-label="Agent is typing">
        <div class="message__meta">
          <span class="avatar avatar--agent" aria-hidden="true">
            <ShieldCheck :size="13" :stroke-width="2.2" />
          </span>
          <span class="message__role">agent</span>
          <span class="message__typing-label">thinking</span>
        </div>
        <div class="message__bubble message__bubble--typing">
          <span></span>
          <span></span>
          <span></span>
        </div>
      </div>
    </div>

    <div class="composer-wrap">
      <div v-if="sendError" class="send-error" role="alert">
        <AlertCircle :size="14" />
        <span>{{ sendError }}</span>
      </div>
      <div class="composer-shell">
        <div v-if="mention" class="mention-list" @mousedown.prevent>
          <div class="mention-list__header">
            <div class="mention-list__head-left">
              <button
                v-if="mention.category"
                type="button"
                class="mention-back"
                @click="backToCategories"
              >
                <ChevronLeft :size="13" />
                Back
              </button>
              <span class="mention-list__header-title">
                <component
                  :is="mention.category === 'connector' ? Plug : AtSign"
                  :size="13"
                />
                {{
                  mention.category === 'connector'
                    ? 'Reference OpenMetadata'
                    : 'Reference a source'
                }}
              </span>
            </div>
            <span class="mention-list__hint">
              {{
                mention.category
                  ? '↑↓ navigate · Enter select · Esc close'
                  : '↑↓ navigate · Enter open · Esc close'
              }}
            </span>
          </div>

          <template v-if="!mention.category">
            <div v-if="filteredCategories.length === 0" class="mention-list__state">
              <span>No reference categories match “{{ mention.query }}”.</span>
            </div>
            <div
              v-else
              id="mention-listbox"
              ref="mentionListEl"
              class="mention-list__items"
              role="listbox"
              aria-label="Reference categories"
            >
              <button
                v-for="(category, index) in filteredCategories"
                :id="`mention-category-${category.key}`"
                :key="category.key"
                type="button"
                role="option"
                class="mention-item mention-category"
                :class="{ 'is-active': index === activeIndex }"
                :aria-selected="index === activeIndex"
                @mouseenter="activeIndex = index"
                @mousedown.prevent="chooseCategory(category.key)"
              >
                <span
                  class="mention-category__icon"
                  :class="`mention-category__icon--${category.key}`"
                  aria-hidden="true"
                >
                  <component :is="category.icon" :size="16" />
                </span>
                <span class="mention-item__body">
                  <span class="mention-item__name">{{ category.title }}</span>
                  <span class="mention-item__sub">{{ category.description }}</span>
                </span>
                <ChevronRight :size="15" class="mention-category__arrow" aria-hidden="true" />
              </button>
            </div>
          </template>

          <template v-else-if="mention.category === 'connector'">
            <div v-if="mentionLoading" class="mention-list__state">
              <Loader2 :size="14" class="spin" />
              Loading OpenMetadata…
            </div>
            <div v-else-if="mentionLoadError" class="mention-list__state">
              <AlertCircle :size="14" />
              <span>Unable to load OpenMetadata.</span>
              <button type="button" class="mention-list__retry" @click="retryMentionLoad">
                Retry
              </button>
            </div>
            <div v-else-if="filteredMentionConnectors.length === 0" class="mention-list__state">
              <span v-if="publishedConnectors.length === 0">
                No published OpenMetadata entries yet. Publish entries on the OpenMetadata page
                first.
              </span>
              <span v-else>No published OpenMetadata entries match “{{ mention.query }}”.</span>
            </div>
            <div
              v-else
              id="mention-listbox"
              ref="mentionListEl"
              class="mention-list__items"
              role="listbox"
              aria-label="Published OpenMetadata entries"
            >
              <button
                v-for="(connector, index) in filteredMentionConnectors"
                :id="`mention-option-${connector.id}`"
                :key="connector.id"
                type="button"
                role="option"
                class="mention-item"
                :class="{ 'is-active': index === activeIndex }"
                :aria-selected="index === activeIndex"
                @mouseenter="activeIndex = index"
                @mousedown.prevent="selectConnector(connector)"
              >
                <span
                  class="mention-item__avatar mention-avatar--metadata"
                  aria-hidden="true"
                >
                  {{ connector.name.charAt(0).toUpperCase() }}
                </span>
                <span class="mention-item__body">
                  <span class="mention-item__top">
                    <span class="mention-item__name">{{ connector.name }}</span>
                    <span class="mention-item__type mention-type--domain">
                      {{ connector.domain }}
                    </span>
                  </span>
                  <span class="mention-item__bottom">
                    <code class="mention-item__id">{{ connector.id }}</code>
                    <span class="mention-item__sep" aria-hidden="true">·</span>
                    <span class="mention-item__layer">{{ connector.subDomain }}</span>
                  </span>
                </span>
              </button>
            </div>
          </template>
        </div>

        <div class="composer">
          <div class="composer__field">
            <div
              ref="editorEl"
              class="composer__input"
              :class="{ 'is-empty': !editorHasContent, 'is-disabled': sending }"
              :contenteditable="sending ? 'false' : 'true'"
              role="combobox"
              aria-label="Message"
              aria-autocomplete="list"
              aria-multiline="true"
              :aria-expanded="mentionOpen"
              :aria-controls="mentionOpen ? 'mention-listbox' : undefined"
              :aria-activedescendant="activeMentionOptionId"
              :aria-disabled="sending"
              data-placeholder="Ask about this task..."
              spellcheck="false"
              @input="handleInput"
              @keydown="handleKeydown"
              @click="handleEditorClick"
              @blur="handleBlur"
            ></div>
          </div>
          <button
            type="button"
            class="composer__send"
            :disabled="!canSend"
            aria-label="Send message"
            @click="handleSend"
          >
            <Send :size="17" :stroke-width="2.1" />
          </button>
        </div>
      </div>
      <div class="composer-meta">
        <p class="composer__hint">
          Enter to send · Shift + Enter for a new line · @ to reference OpenMetadata
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chat-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chat-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 22px 10px;
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.message {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-width: 82%;
  animation: message-in 0.28s ease both;
}

.message--agent {
  align-self: flex-start;
}

.message--user {
  align-self: flex-end;
  align-items: flex-end;
}

.message__meta {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 4px;
}

.message--user .message__meta {
  flex-direction: row-reverse;
}

.avatar {
  display: grid;
  place-items: center;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  flex-shrink: 0;
}

.avatar--agent {
  background: linear-gradient(135deg, var(--accent), #7c3aed);
  color: #fff;
  box-shadow: 0 3px 8px rgba(79, 70, 229, 0.25);
}

.avatar--user {
  background: var(--surface-muted);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}

.message__role {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-subtle);
}

.message__typing-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-subtle);
}

.message__bubble {
  padding: 10px 14px;
  font-size: 13.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.message--agent .message__bubble {
  background: var(--surface);
  border: 1px solid #e3e8f1;
  border-radius: 4px 15px 15px 15px;
  color: var(--text);
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.03),
    0 8px 20px -16px rgba(15, 23, 42, 0.22);
}

.message__link {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
}

.message--agent .message__link {
  color: var(--accent-strong);
  font-weight: 550;
}

.message--agent .message__link:hover {
  color: var(--accent);
}

.message--user .message__bubble {
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 58%, #7c3aed 100%);
  color: #fff;
  border-radius: 15px 4px 15px 15px;
  box-shadow: 0 10px 22px -8px rgba(79, 70, 229, 0.42);
}

.message__bubble--typing {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 15px 18px;
}

.message__bubble--typing span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-subtle);
  animation: typing 1.1s ease-in-out infinite;
}

.message__bubble--typing span:nth-child(2) {
  animation-delay: 0.15s;
}

.message__bubble--typing span:nth-child(3) {
  animation-delay: 0.3s;
}

.composer-wrap {
  padding: 10px 16px 12px;
  border-top: 1px solid rgba(230, 234, 242, 0.9);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.65), #ffffff 58%);
}

.send-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 7px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 12.5px;
  font-weight: 500;
}

.composer-shell {
  position: relative;
}

.mention-list {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 30;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow:
    0 20px 44px -16px rgba(15, 23, 42, 0.28),
    0 2px 6px rgba(15, 23, 42, 0.05);
  animation: mention-in 0.14s ease both;
}

.mention-list__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--border);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.mention-list__head-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.mention-back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 22px;
  padding: 0 6px 0 3px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0;
  text-transform: none;
  flex-shrink: 0;
  transition:
    background 0.15s ease,
    color 0.15s ease,
    border-color 0.15s ease;
}

.mention-back:hover {
  background: var(--accent-soft);
  border-color: #c7d2fe;
  color: var(--accent-strong);
}

.mention-list__header-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--accent-strong);
}

.mention-list__hint {
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0;
  text-transform: none;
  color: var(--text-subtle);
  white-space: nowrap;
}

.mention-list__items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 210px;
  overflow-y: auto;
  padding: 5px;
}

.mention-list__state {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 18px 14px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-muted);
  text-align: center;
}

.mention-list__retry {
  padding: 4px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 600;
  transition:
    background 0.15s ease,
    border-color 0.15s ease;
}

.mention-list__retry:hover {
  background: var(--accent-soft);
  border-color: #c7d2fe;
}

.mention-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: none;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  transition: background 0.12s ease;
}

.mention-item.is-active {
  background: var(--accent-soft);
}

.mention-category {
  gap: 10px;
  padding: 8px 10px;
}

.mention-category__icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  flex-shrink: 0;
}

.mention-category__icon--connector {
  background: #ecfeff;
  color: #0891b2;
}

.mention-category__icon--mcp {
  background: #ecfdf5;
  color: #059669;
}

.mention-category__arrow {
  flex-shrink: 0;
  color: var(--text-subtle);
  transition:
    color 0.12s ease,
    transform 0.12s ease;
}

.mention-category:hover .mention-category__arrow,
.mention-category.is-active .mention-category__arrow {
  color: var(--accent-strong);
  transform: translateX(2px);
}

.mention-item__sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--text-muted);
}

.mention-item__avatar {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}

.mention-avatar--metadata {
  background: linear-gradient(135deg, #eef2ff 0%, #f5f3ff 100%);
  color: var(--accent-strong);
}

.mention-type--domain {
  background: #eef2ff;
  border-color: #c7d2fe;
  color: #4338ca;
}

.mention-avatar--collibra {
  background: #f5f3ff;
  color: #7c3aed;
}

.mention-avatar--mariadb {
  background: #e0f2fe;
  color: #0284c7;
}

.mention-avatar--postgresql {
  background: #e0e7ff;
  color: #4338ca;
}

.mention-avatar--mcp {
  background: #ecfdf5;
  color: #059669;
  border: 1px solid #d1fae5;
}

.mention-item__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.mention-item__top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.mention-item__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.mention-item__type {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 650;
}

.mention-type--collibra {
  background: #f5f3ff;
  color: #6d28d9;
}

.mention-type--mariadb {
  background: #e0f2fe;
  color: #0369a1;
}

.mention-type--postgresql {
  background: #e0e7ff;
  color: #4338ca;
}

.mention-type--mcp {
  background: #ecfdf5;
  color: #047857;
}

.mention-item__bottom {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mention-item__id {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-muted);
}

.mention-item__sep {
  color: var(--text-subtle);
  font-size: 11px;
}

.mention-item__layer {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-subtle);
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 7px 8px 7px 14px;
  border: 1px solid var(--border-strong);
  border-radius: 15px;
  background: var(--surface);
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.03),
    0 10px 26px -18px rgba(15, 23, 42, 0.24);
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease;
}

.composer:focus-within {
  border-color: var(--accent);
  box-shadow:
    0 0 0 4px var(--accent-ring),
    0 12px 28px -18px rgba(79, 70, 229, 0.35);
}

.composer__field {
  position: relative;
  flex: 1;
  min-width: 0;
}

:deep(.reference-chip) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  height: 22px;
  margin: 0 2px;
  padding: 0 3px 0 6px;
  border: 1px solid;
  border-radius: 7px;
  vertical-align: middle;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  user-select: none;
  animation: mention-in 0.14s ease both;
}

:deep(.reference-chip::before) {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.85;
  flex-shrink: 0;
}

:deep(.reference-chip--connector) {
  background: #eff6ff;
  border-color: #bfdbfe;
  color: #1d4ed8;
}

:deep(.reference-chip--mcp) {
  background: #ecfdf5;
  border-color: #a7f3d0;
  color: #047857;
}

:deep(.reference-chip__name) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.reference-chip__id) {
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.72);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.reference-chip__remove) {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: currentColor;
  font-size: 12px;
  line-height: 1;
  opacity: 0.62;
  flex-shrink: 0;
  transition:
    background 0.14s ease,
    opacity 0.14s ease;
}

:deep(.reference-chip__remove:hover) {
  opacity: 1;
  background: rgba(255, 255, 255, 0.85);
}

.composer__input {
  width: 100%;
  min-width: 0;
  min-height: 32px;
  border: none;
  outline: none;
  background: transparent;
  padding: 6px 0;
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.5;
  max-height: 140px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
  cursor: text;
}

.composer__input.is-empty::before {
  content: attr(data-placeholder);
  position: absolute;
  top: 6px;
  left: 0;
  color: var(--text-subtle);
  pointer-events: none;
}

.composer__input.is-disabled {
  opacity: 0.65;
  cursor: default;
}

.composer__send {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 11px;
  background: linear-gradient(135deg, #4f46e5 0%, #6366f1 56%, #7c3aed 100%);
  color: #fff;
  flex-shrink: 0;
  box-shadow: 0 8px 18px -6px rgba(79, 70, 229, 0.45);
  transition:
    transform 0.16s ease,
    opacity 0.16s ease,
    box-shadow 0.16s ease,
    filter 0.16s ease;
}

.composer__send:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.04);
  box-shadow: 0 10px 22px -6px rgba(79, 70, 229, 0.5);
}

.composer__send:disabled {
  opacity: 0.42;
  box-shadow: none;
}

.composer-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}

.composer__hint {
  padding-left: 4px;
  font-size: 11.5px;
  color: var(--text-subtle);
}

.composer-meta__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.extract-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid #d9e1ff;
  border-radius: var(--radius-pill);
  background: linear-gradient(180deg, #f6f8ff, #eef2ff);
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 650;
  transition:
    background 0.18s ease,
    color 0.18s ease,
    border-color 0.18s ease,
    transform 0.18s ease,
    box-shadow 0.18s ease;
}

.extract-btn:hover:not(:disabled) {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
  transform: translateY(-1px);
  box-shadow: var(--shadow-accent);
}

.extract-btn:disabled {
  opacity: 0.7;
}

.tooltip-wrap {
  position: relative;
  display: inline-flex;
}

.extract-tooltip {
  position: absolute;
  right: 0;
  bottom: calc(100% + 10px);
  z-index: 20;
  width: max-content;
  max-width: 268px;
  padding: 9px 11px;
  border-radius: 10px;
  background: #0f172a;
  color: #f8fafc;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.5;
  text-align: left;
  white-space: normal;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.22);
  opacity: 0;
  visibility: hidden;
  transform: translateY(4px);
  transition:
    opacity 0.16s ease,
    transform 0.16s ease,
    visibility 0.16s ease;
  pointer-events: none;
}

.extract-tooltip::after {
  content: '';
  position: absolute;
  top: 100%;
  right: 24px;
  border: 5px solid transparent;
  border-top-color: #0f172a;
}

.tooltip-wrap:hover .extract-tooltip,
.tooltip-wrap:focus-within .extract-tooltip {
  opacity: 1;
  visibility: visible;
  transform: translateY(0);
}

.extract-error {
  font-size: 12px;
  font-weight: 500;
  color: var(--danger);
}

.extracted {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 7px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--accent-soft);
  border: 1px dashed #c7d2fe;
}

.extracted__label {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--accent-strong);
}

.extracted__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.extracted__chip {
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 600;
  border: 1px solid var(--accent-soft-strong);
}

@keyframes mention-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes message-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes typing {
  0%,
  60%,
  100% {
    transform: translateY(0);
    opacity: 0.45;
  }
  30% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

@media (max-width: 1024px) {
  .chat-panel {
    min-height: 540px;
  }

  .message {
    max-width: 94%;
  }
}
</style>
