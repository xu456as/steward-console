<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  AlertTriangle,
  Database,
  LayoutGrid,
  Loader2,
  Maximize2,
  Network,
  Sparkles,
  Table2,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import type { LinkTypeSpec, ObjectTypeSpec, OntologyDraft } from '@shared'

export interface CanvasDiffBadge {
  changeType: 'add' | 'modify' | 'delete'
  proposalItemId: string
  summary: string
}

const props = withDefaults(
  defineProps<{
    draft: OntologyDraft
    selectedObjectId?: string | null
    selectedLinkId?: string | null
    driftObjectIds?: Set<string>
    driftLinkIds?: Set<string>
    objectDiffMap?: Record<string, CanvasDiffBadge>
    linkDiffMap?: Record<string, CanvasDiffBadge>
    ghostObjects?: Array<ObjectTypeSpec & { proposalItemId: string }>
    ghostLinks?: Array<LinkTypeSpec & { proposalItemId: string }>
    viewMode?: 'canvas' | 'table'
    inferring?: boolean
    readonly?: boolean
  }>(),
  {
    selectedObjectId: null,
    selectedLinkId: null,
    viewMode: 'canvas',
    inferring: false,
    readonly: false,
  },
)

const emit = defineEmits<{
  selectObject: [objectId: string]
  selectLink: [linkId: string]
  clearSelection: []
  switchView: [mode: 'canvas' | 'table']
  runInferring: []
  moveObject: [payload: { objectId: string; x: number; y: number }]
  autoLayout: []
  acceptProposalItem: [proposalItemId: string]
  rejectProposalItem: [proposalItemId: string]
}>()

const CARD_WIDTH = 180
const CARD_HEIGHT = 48
const DIFF_BAR_HEIGHT = 24

const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)
const panning = ref(false)
const panStart = ref({ x: 0, y: 0 })
const panOrigin = ref({ x: 0, y: 0 })
const panMoved = ref(false)
const suppressStageClick = ref(false)

const draggingId = ref<string | null>(null)
const dragOffset = ref({ x: 0, y: 0 })
const dragStartPos = ref({ x: 0, y: 0 })
const dragMoved = ref(false)
const suppressNextCardClick = ref(false)
const localPositions = ref<Record<string, { x: number; y: number }>>({})

// Clear optimistic local drag positions once the persisted draft updates from the store
watch(
  () => props.draft,
  () => {
    if (!draggingId.value && Object.keys(localPositions.value).length > 0) {
      localPositions.value = {}
    }
  },
)

const allObjects = computed(() => {
  const existingIds = new Set(props.draft.objects.map((o) => o.id))
  const extras = (props.ghostObjects ?? []).filter((g) => !existingIds.has(g.id))
  return [
    ...props.draft.objects.map((o) => ({ ...o, isGhost: false, proposalItemId: '' })),
    ...extras.map((g) => ({ ...g, isGhost: true })),
  ]
})

function getCardPosition(obj: ObjectTypeSpec, index: number): { x: number; y: number } {
  if (localPositions.value[obj.id]) return localPositions.value[obj.id]
  if (obj.position) return obj.position
  return {
    x: 60 + (index % 3) * 300,
    y: 60 + Math.floor(index / 3) * 130,
  }
}

function getCardHeight(hasDiff: boolean): number {
  return CARD_HEIGHT + (hasDiff ? DIFF_BAR_HEIGHT : 0)
}

function isObjectBound(obj: ObjectTypeSpec): boolean {
  return Boolean(obj.binding?.primaryTableFqn?.trim())
}

function isLinkBound(link: LinkTypeSpec): boolean {
  const b = link.binding
  if (!b) return false
  const hasFk =
    b.mode === 'foreign_key' &&
    b.joinColumns.some((jc) => jc.sourceColumn.trim() && jc.targetColumn.trim())
  const hasBridge =
    b.mode === 'bridge_table' &&
    Boolean(
      b.bridgeTableFqn.trim() &&
        b.sourceKeyColumn.trim() &&
        b.bridgeSourceColumn.trim() &&
        b.bridgeTargetColumn.trim() &&
        b.targetKeyColumn.trim(),
    )
  return hasFk || hasBridge
}

const positionedObjects = computed(() =>
  allObjects.value.map((obj, index) => {
    const pos = getCardPosition(obj, index)
    const diff = obj.isGhost
      ? ({ changeType: 'add', proposalItemId: obj.proposalItemId, summary: 'Proposed Object' } as CanvasDiffBadge)
      : (props.objectDiffMap?.[obj.id] ?? null)
    const height = getCardHeight(Boolean(diff))
    return {
      obj,
      x: pos.x,
      y: pos.y,
      width: CARD_WIDTH,
      height,
      isBound: isObjectBound(obj),
      hasDrift: props.driftObjectIds?.has(obj.id) ?? false,
      diff,
    }
  }),
)

const posMap = computed(() => {
  const map = new Map<string, (typeof positionedObjects.value)[number]>()
  for (const item of positionedObjects.value) {
    map.set(item.obj.id, item)
  }
  return map
})

const allLinks = computed(() => {
  const existingIds = new Set(props.draft.links.map((l) => l.id))
  const extras = (props.ghostLinks ?? []).filter((g) => !existingIds.has(g.id))
  return [
    ...props.draft.links.map((l) => ({ ...l, isGhost: false, proposalItemId: '' })),
    ...extras.map((g) => ({ ...g, isGhost: true })),
  ]
})

const renderedLinks = computed(() => {
  // Group parallel links between the same unordered node pair so curved edges & labels never overlap
  const pairTotals = new Map<string, number>()
  const pairSeen = new Map<string, number>()
  for (const link of allLinks.value) {
    const key = [link.sourceObjectId, link.targetObjectId].sort().join('::')
    pairTotals.set(key, (pairTotals.get(key) ?? 0) + 1)
  }

  return allLinks.value
    .map((link) => {
      const source = posMap.value.get(link.sourceObjectId)
      const target = posMap.value.get(link.targetObjectId)
      if (!source || !target) return null

      const pairKey = [link.sourceObjectId, link.targetObjectId].sort().join('::')
      const totalInPair = pairTotals.get(pairKey) ?? 1
      const indexInPair = pairSeen.get(pairKey) ?? 0
      pairSeen.set(pairKey, indexInPair + 1)
      const curveOffset = totalInPair > 1 ? (indexInPair - (totalInPair - 1) / 2) * 52 : 0

      let pathD: string
      let midX: number
      let midY: number

      if (source.obj.id === target.obj.id) {
        // Self-referencing loop arching cleanly above the top edge of the card
        const loopRise = 68 + indexInPair * 34
        const startX = source.x + source.width * 0.3
        const endX = source.x + source.width * 0.72
        const y = source.y
        pathD = `M ${startX} ${y} C ${startX - 42} ${y - loopRise}, ${endX + 42} ${y - loopRise}, ${endX} ${y}`
        midX = (startX + endX) / 2
        midY = y - loopRise * 0.78
      } else {
        const sx = source.x + source.width / 2
        const sy = source.y + source.height / 2
        const tx = target.x + target.width / 2
        const ty = target.y + target.height / 2

        // Connect from right/left edge depending on relative X
        const startX = sx <= tx ? source.x + source.width : source.x
        const startY = sy + curveOffset * 0.25
        const endX = sx <= tx ? target.x : target.x + target.width
        const endY = ty + curveOffset * 0.25

        const dx = Math.max(60, Math.abs(endX - startX) * 0.45)
        const c1x = sx <= tx ? startX + dx : startX - dx
        const c2x = sx <= tx ? endX - dx : endX + dx
        const c1y = startY + curveOffset
        const c2y = endY + curveOffset

        pathD = `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`
        // Midpoint of cubic Bezier at t=0.5
        midX = 0.125 * startX + 0.375 * c1x + 0.375 * c2x + 0.125 * endX
        midY = 0.125 * startY + 0.375 * c1y + 0.375 * c2y + 0.125 * endY
      }

      const diff: CanvasDiffBadge | null = link.isGhost
        ? { changeType: 'add', proposalItemId: link.proposalItemId, summary: 'Proposed Link' }
        : (props.linkDiffMap?.[link.id] ?? null)

      return {
        link,
        pathD,
        midX,
        midY,
        isBound: isLinkBound(link),
        hasDrift: props.driftLinkIds?.has(link.id) ?? false,
        diff,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
})

function zoomIn(): void {
  zoom.value = Math.min(1.8, Math.round((zoom.value + 0.15) * 100) / 100)
}

function zoomOut(): void {
  zoom.value = Math.max(0.45, Math.round((zoom.value - 0.15) * 100) / 100)
}

function resetView(): void {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

function handleWheel(event: WheelEvent): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault()
    if (event.deltaY < 0) zoomIn()
    else zoomOut()
  }
}

function attachWindowListeners(): void {
  window.addEventListener('mousemove', handleMouseMove)
  window.addEventListener('mouseup', handleMouseUp)
}

function detachWindowListeners(): void {
  window.removeEventListener('mousemove', handleMouseMove)
  window.removeEventListener('mouseup', handleMouseUp)
}

onBeforeUnmount(() => {
  detachWindowListeners()
})

function startPan(event: MouseEvent): void {
  if (event.button !== 0 || draggingId.value) return
  panning.value = true
  panMoved.value = false
  panOrigin.value = { x: event.clientX, y: event.clientY }
  panStart.value = { x: event.clientX - panX.value, y: event.clientY - panY.value }
  attachWindowListeners()
}

function startDragCard(event: MouseEvent, item: (typeof positionedObjects.value)[number]): void {
  if (event.button !== 0 || item.obj.isGhost) return
  event.stopPropagation()
  event.preventDefault()
  draggingId.value = item.obj.id
  dragMoved.value = false
  dragStartPos.value = { x: item.x, y: item.y }
  dragOffset.value = {
    x: event.clientX / zoom.value - item.x,
    y: event.clientY / zoom.value - item.y,
  }
  attachWindowListeners()
}

function handleCardClick(item: (typeof positionedObjects.value)[number]): void {
  if (suppressNextCardClick.value) {
    suppressNextCardClick.value = false
    return
  }
  emit('selectObject', item.obj.id)
}

function handleStageClick(): void {
  if (suppressStageClick.value) {
    suppressStageClick.value = false
    return
  }
  emit('clearSelection')
}

function handleMouseMove(event: MouseEvent): void {
  if (draggingId.value) {
    const x = Math.round(event.clientX / zoom.value - dragOffset.value.x)
    const y = Math.round(event.clientY / zoom.value - dragOffset.value.y)
    if (Math.abs(x - dragStartPos.value.x) > 3 || Math.abs(y - dragStartPos.value.y) > 3) {
      dragMoved.value = true
    }
    localPositions.value[draggingId.value] = { x, y }
    return
  }
  if (panning.value) {
    if (Math.abs(event.clientX - panOrigin.value.x) > 3 || Math.abs(event.clientY - panOrigin.value.y) > 3) {
      panMoved.value = true
    }
    panX.value = event.clientX - panStart.value.x
    panY.value = event.clientY - panStart.value.y
  }
}

function handleMouseUp(): void {
  detachWindowListeners()
  if (draggingId.value) {
    const id = draggingId.value
    const pos = localPositions.value[id]
    draggingId.value = null
    if (pos && (pos.x !== dragStartPos.value.x || pos.y !== dragStartPos.value.y)) {
      suppressNextCardClick.value = dragMoved.value
      if (!props.readonly) {
        emit('moveObject', { objectId: id, x: pos.x, y: pos.y })
      }
    } else if (pos) {
      delete localPositions.value[id]
    }
    dragMoved.value = false
  }
  if (panning.value) {
    suppressStageClick.value = panMoved.value
    panMoved.value = false
  }
  panning.value = false
}
</script>

<template>
  <div
    class="canvas-stage"
    @wheel="handleWheel"
    @mousedown="startPan"
    @click="handleStageClick"
  >
    <!-- Floating Canvas|Tables Switch -->
    <div
      v-if="!readonly"
      class="canvas-view-switch"
      role="group"
      aria-label="Canvas and Tables view switch"
      @mousedown.stop
      @click.stop
    >
      <button
        type="button"
        class="view-switch-btn"
        :class="{ 'is-active': viewMode === 'canvas' }"
        :aria-pressed="viewMode === 'canvas'"
        @click="emit('switchView', 'canvas')"
      >
        <Network :size="13" />
        Canvas
      </button>
      <span class="view-switch-sep" aria-hidden="true">|</span>
      <button
        type="button"
        class="view-switch-btn"
        :class="{ 'is-active': viewMode === 'table' }"
        :aria-pressed="viewMode === 'table'"
        @click="emit('switchView', 'table')"
      >
        <Table2 :size="13" />
        Tables
      </button>
    </div>

    <!-- Floating Top-Right Controls -->
    <div class="canvas-top-right" @mousedown.stop @click.stop>
      <button
        v-if="!readonly && positionedObjects.length > 0"
        type="button"
        class="datasets-btn"
        :disabled="inferring"
        @click="emit('runInferring')"
      >
        <Loader2 v-if="inferring" :size="13" class="spin" />
        <Database v-else :size="13" />
        Selected DataSets
      </button>

      <div class="canvas-controls">
        <button type="button" class="ctrl-btn" title="Zoom out" @click="zoomOut">
          <ZoomOut :size="14" />
        </button>
        <span class="zoom-label">{{ Math.round(zoom * 100) }}%</span>
        <button type="button" class="ctrl-btn" title="Zoom in" @click="zoomIn">
          <ZoomIn :size="14" />
        </button>
        <button type="button" class="ctrl-btn" title="Reset view" @click="resetView">
          <Maximize2 :size="14" />
        </button>
        <template v-if="!readonly">
          <span class="ctrl-sep"></span>
          <button
            type="button"
            class="ctrl-btn ctrl-btn--wide"
            title="Automatically arrange Object cards"
            @click="emit('autoLayout')"
          >
            <LayoutGrid :size="14" />
            Auto Layout
          </button>
        </template>
      </div>
    </div>

    <div v-if="positionedObjects.length === 0" class="canvas-empty">
      <Sparkles :size="26" class="canvas-empty__icon" />
      <h3>{{ readonly ? 'Empty Version Snapshot' : 'Start Modeling Your Ontology' }}</h3>
      <p v-if="!readonly">
        Add your first Object Type manually or run Schema Inferring on selected OpenMetadata tables to
        populate the ER-style canvas.
      </p>
      <p v-else>This version snapshot does not contain any Object Types.</p>
      <button
        v-if="!readonly"
        type="button"
        class="btn-primary canvas-empty__cta"
        :disabled="inferring"
        @mousedown.stop
        @click.stop="emit('runInferring')"
      >
        <Loader2 v-if="inferring" :size="14" class="spin" />
        <Sparkles v-else :size="14" />
        Button-Up Modeling
      </button>
    </div>

    <div
      v-else
      class="canvas-world"
      :style="{
        transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
      }"
    >
      <!-- SVG Edge Layer -->
      <svg class="canvas-edges" width="4000" height="3000" aria-label="Ontology relationship links">
        <defs>
          <marker
            id="arrow-bound"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d9488" />
          </marker>
          <marker
            id="arrow-unbound"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5" />
          </marker>
          <marker
            id="arrow-add"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
          </marker>
        </defs>

        <g
          v-for="edge in renderedLinks"
          :key="edge.link.id"
          class="edge-group"
          @click.stop="emit('selectLink', edge.link.id)"
        >
          <path :d="edge.pathD" class="edge-hit" />
          <path
            :d="edge.pathD"
            class="edge-path"
            :class="{
              'is-bound': edge.isBound,
              'is-unbound': !edge.isBound,
              'is-selected': selectedLinkId === edge.link.id,
              'is-drift': edge.hasDrift,
              'is-diff-add': edge.diff?.changeType === 'add',
              'is-diff-modify': edge.diff?.changeType === 'modify',
              'is-diff-delete': edge.diff?.changeType === 'delete',
            }"
            :marker-end="
              edge.diff?.changeType === 'add'
                ? 'url(#arrow-add)'
                : selectedLinkId === edge.link.id
                  ? 'url(#arrow-active)'
                  : edge.isBound
                    ? 'url(#arrow-bound)'
                    : 'url(#arrow-unbound)'
            "
            :marker-start="
              edge.link.direction === 'bidirectional'
                ? edge.isBound
                  ? 'url(#arrow-bound)'
                  : 'url(#arrow-unbound)'
                : undefined
            "
          />
        </g>
      </svg>

      <!-- Floating Link Labels -->
      <div
        v-for="edge in renderedLinks"
        :key="`label-${edge.link.id}`"
        class="edge-label"
        :class="{
          'is-bound': edge.isBound,
          'is-unbound': !edge.isBound,
          'is-selected': selectedLinkId === edge.link.id,
          'is-drift': edge.hasDrift,
          'is-diff-add': edge.diff?.changeType === 'add',
          'is-diff-modify': edge.diff?.changeType === 'modify',
          'is-diff-delete': edge.diff?.changeType === 'delete',
        }"
        :style="{ left: `${edge.midX}px`, top: `${edge.midY}px` }"
        @mousedown.stop
        @click.stop="emit('selectLink', edge.link.id)"
      >
        <span class="edge-label__name">{{ edge.link.displayName }}</span>
        <span class="edge-label__card">{{ edge.link.cardinality }}</span>
        <AlertTriangle v-if="edge.hasDrift" :size="11" class="drift-icon" />
        <span v-if="edge.diff" class="inline-diff-actions">
          <button
            type="button"
            class="diff-mini-btn diff-mini-btn--ok"
            title="Accept proposed link"
            @click.stop="emit('acceptProposalItem', edge.diff.proposalItemId)"
          >
            ✓
          </button>
          <button
            type="button"
            class="diff-mini-btn diff-mini-btn--no"
            title="Reject proposed link"
            @click.stop="emit('rejectProposalItem', edge.diff.proposalItemId)"
          >
            ✕
          </button>
        </span>
      </div>

      <!-- Compact Object Nodes -->
      <article
        v-for="item in positionedObjects"
        :key="item.obj.id"
        class="object-card"
        :class="{
          'is-bound': item.isBound,
          'is-unbound': !item.isBound,
          'is-selected': selectedObjectId === item.obj.id,
          'is-dragging': draggingId === item.obj.id,
          'is-readonly': readonly,
          'is-drift': item.hasDrift,
          'is-diff-add': item.diff?.changeType === 'add',
          'is-diff-modify': item.diff?.changeType === 'modify',
          'is-diff-delete': item.diff?.changeType === 'delete',
        }"
        :style="{ left: `${item.x}px`, top: `${item.y}px`, width: `${item.width}px` }"
        @mousedown="startDragCard($event, item)"
        @click.stop="handleCardClick(item)"
      >
        <div v-if="item.diff" class="card-diff-bar" :class="`card-diff-bar--${item.diff.changeType}`">
          <span>
            {{
              item.diff.changeType === 'add'
                ? '+ Proposed Add'
                : item.diff.changeType === 'modify'
                  ? '~ Proposed Edit'
                  : '− Proposed Delete'
            }}
          </span>
          <span class="inline-diff-actions">
            <button
              type="button"
              class="diff-mini-btn diff-mini-btn--ok"
              title="Accept proposal"
              @click.stop="emit('acceptProposalItem', item.diff.proposalItemId)"
            >
              Accept
            </button>
            <button
              type="button"
              class="diff-mini-btn diff-mini-btn--no"
              title="Reject proposal"
              @click.stop="emit('rejectProposalItem', item.diff.proposalItemId)"
            >
              Reject
            </button>
          </span>
        </div>

        <header class="card-head">
          <h4 class="card-title" :title="item.obj.displayName">{{ item.obj.displayName }}</h4>
          <span v-if="item.hasDrift" class="drift-pill" title="Schema drift detected">
            <AlertTriangle :size="11" />
            Drift
          </span>
        </header>
      </article>
    </div>

    <!-- Compact Binding Status Legend -->
    <div
      v-if="positionedObjects.length > 0"
      class="canvas-legend"
      aria-label="Binding status legend"
      @mousedown.stop
      @click.stop
    >
      <span class="legend-item">
        <span class="legend-swatch legend-swatch--bound" aria-hidden="true"></span>
        Bound
      </span>
      <span class="legend-item">
        <span class="legend-swatch legend-swatch--unbound" aria-hidden="true"></span>
        Unbound
      </span>
    </div>
  </div>
</template>

<style scoped>
.canvas-stage {
  position: relative;
  flex: 1;
  min-height: 360px;
  overflow: hidden;
  background-color: #fafcff;
  background-image: radial-gradient(#dce3f0 1px, transparent 1px);
  background-size: 20px 20px;
  cursor: grab;
  user-select: none;
}

.canvas-stage:active {
  cursor: grabbing;
}

.canvas-view-switch {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  box-shadow: var(--shadow-xs);
}

.view-switch-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.view-switch-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.view-switch-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-weight: 700;
}

.view-switch-sep {
  color: var(--border-strong);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  user-select: none;
  padding: 0 2px;
}

.canvas-top-right {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.datasets-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  box-shadow: var(--shadow-xs);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.datasets-btn:hover:not(:disabled) {
  background: var(--surface-muted);
  color: var(--text);
}

.datasets-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.canvas-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  box-shadow: var(--shadow-xs);
}

.ctrl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.ctrl-btn:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.ctrl-btn--wide {
  padding: 0 9px;
}

.zoom-label {
  min-width: 38px;
  text-align: center;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.ctrl-sep {
  width: 1px;
  height: 16px;
  background: var(--border);
  margin: 0 2px;
}

.canvas-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  color: var(--text-muted);
}

.canvas-empty__icon {
  color: var(--accent);
}

.canvas-empty h3 {
  font-size: 15px;
  color: var(--text);
}

.canvas-empty__cta {
  margin-top: 8px;
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
}

.canvas-world {
  position: relative;
  width: 4000px;
  height: 3000px;
  transform-origin: 0 0;
}

.canvas-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.edge-group {
  pointer-events: stroke;
  cursor: pointer;
}

.edge-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 16;
}

.edge-path {
  fill: none;
  stroke: #94a3b8;
  stroke-width: 2;
  transition: stroke 0.15s ease, stroke-width 0.15s ease;
}

.edge-path.is-bound {
  stroke: #0d9488;
}

.edge-path.is-unbound {
  stroke: #d97706;
  stroke-dasharray: 5 4;
}

.edge-path.is-selected {
  stroke: #4f46e5;
  stroke-width: 3;
}

.edge-path.is-drift {
  stroke: #dc2626;
  stroke-dasharray: 5 4;
}

.edge-path.is-diff-add {
  stroke: #059669;
  stroke-width: 2.5;
  stroke-dasharray: 6 4;
}

.edge-path.is-diff-modify {
  stroke: #d97706;
  stroke-width: 2.5;
}

.edge-path.is-diff-delete {
  stroke: #dc2626;
  stroke-dasharray: 4 4;
}

.edge-label {
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background: rgba(255, 255, 255, 0.96);
  box-shadow: var(--shadow-xs);
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
}

.edge-label.is-bound {
  border-color: #5eead4;
  background: rgba(240, 253, 250, 0.96);
  color: #0f766e;
}

.edge-label.is-bound .edge-label__card {
  background: #ccfbf1;
  color: #0f766e;
}

.edge-label.is-unbound {
  border-color: #fcd34d;
  background: rgba(255, 251, 235, 0.96);
  color: #b45309;
}

.edge-label.is-unbound .edge-label__card {
  background: #fef3c7;
  color: #92400e;
}

.edge-label.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.edge-label.is-selected .edge-label__card {
  background: #e0e7ff;
  color: var(--accent-strong);
}

.edge-label.is-drift {
  border-color: #fca5a5;
  background: #fef2f2;
  color: #b91c1c;
}

.edge-label.is-diff-add {
  border-color: #6ee7b7;
  background: #ecfdf5;
  color: #047857;
}

.edge-label.is-diff-modify {
  border-color: #fcd34d;
  background: #fffbeb;
  color: #b45309;
}

.edge-label.is-diff-delete {
  border-color: #fca5a5;
  background: #fef2f2;
  color: #b91c1c;
  text-decoration: line-through;
}

.edge-label__card {
  padding: 0 5px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 10px;
}

.object-card {
  position: absolute;
  border-radius: 12px;
  border: 1.5px solid var(--border-strong);
  background: #ffffff;
  box-shadow: 0 8px 20px -10px rgba(15, 23, 42, 0.16);
  overflow: hidden;
  cursor: move;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.object-card.is-bound {
  border: 1.5px solid #0d9488;
  background: #f0fdfa;
  box-shadow: 0 8px 20px -10px rgba(13, 148, 136, 0.24);
}

.object-card.is-bound .card-head {
  background: linear-gradient(180deg, #e6fffa 0%, #f0fdfa 100%);
}

.object-card.is-unbound {
  border: 1.5px dashed #f59e0b;
  background: #fffbeb;
  box-shadow: 0 8px 20px -10px rgba(217, 119, 6, 0.22);
}

.object-card.is-unbound .card-head {
  background: linear-gradient(180deg, #fef3c7 0%, #fffbeb 100%);
}

.object-card:hover {
  border-color: #a5b4fc;
}

.object-card.is-selected {
  border-style: solid;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring), 0 12px 24px -10px rgba(79, 70, 229, 0.35);
}

.object-card.is-dragging {
  z-index: 20;
  cursor: grabbing;
}

.object-card.is-drift {
  border-color: #ef4444;
}

.object-card.is-diff-add {
  border: 2px dashed #10b981;
  background: #f0fdf4;
}

.object-card.is-diff-modify {
  border: 2px solid #f59e0b;
}

.object-card.is-diff-delete {
  border: 2px dashed #ef4444;
  opacity: 0.78;
}

.card-diff-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 10px;
  font-size: 10.5px;
  font-weight: 700;
}

.card-diff-bar--add {
  background: #d1fae5;
  color: #065f46;
}

.card-diff-bar--modify {
  background: #fef3c7;
  color: #92400e;
}

.card-diff-bar--delete {
  background: #fee2e2;
  color: #991b1b;
}

.inline-diff-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.diff-mini-btn {
  padding: 1px 6px;
  border: none;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 700;
}

.diff-mini-btn--ok {
  background: #059669;
  color: #fff;
}

.diff-mini-btn--no {
  background: #dc2626;
  color: #fff;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 48px;
  padding: 0 14px;
  background: linear-gradient(180deg, #f8faff 0%, #ffffff 100%);
}

.card-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.drift-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: var(--radius-pill);
  background: #fef2f2;
  color: #b91c1c;
  font-size: 10px;
  font-weight: 700;
  flex-shrink: 0;
}

.drift-icon {
  color: #dc2626;
}

.canvas-legend {
  position: absolute;
  bottom: 12px;
  left: 12px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 5px 11px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  box-shadow: var(--shadow-xs);
  font-size: 11px;
  font-weight: 650;
  color: var(--text-secondary);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-swatch {
  width: 12px;
  height: 12px;
  border-radius: 4px;
}

.legend-swatch--bound {
  border: 1.5px solid #0d9488;
  background: #ccfbf1;
}

.legend-swatch--unbound {
  border: 1.5px dashed #f59e0b;
  background: #fef3c7;
}
</style>
