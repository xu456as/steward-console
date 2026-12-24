<script setup lang="ts">
import { ChevronDown, ChevronRight, Folder, FolderOpen, Globe } from 'lucide-vue-next'
import type { OpenMetadataDomain } from '@/types'

defineOptions({
  name: 'OpenMetadataDomainTree',
})

const props = withDefaults(
  defineProps<{
    nodes: OpenMetadataDomain[]
    selectedDomainId: string | null
    expandedIds: Set<string>
    selectedCountByDomain: Record<string, number>
    depth?: number
    disabled?: boolean
  }>(),
  {
    depth: 0,
    disabled: false,
  },
)

const emit = defineEmits<{
  select: [domain: OpenMetadataDomain]
  toggleExpand: [domainId: string]
}>()

function hasChildren(node: OpenMetadataDomain): boolean {
  return node.children.length > 0
}

function isExpanded(node: OpenMetadataDomain): boolean {
  return props.expandedIds.has(node.id)
}

function selectedCount(node: OpenMetadataDomain): number {
  return props.selectedCountByDomain[node.id] ?? 0
}
</script>

<template>
  <ul
    class="domain-tree"
    :class="{ 'domain-tree--nested': depth > 0 }"
    :role="depth === 0 ? 'tree' : 'group'"
  >
    <li
      v-for="node in nodes"
      :key="node.id"
      class="domain-tree__item"
      role="treeitem"
      :aria-selected="selectedDomainId === node.id"
      :aria-expanded="hasChildren(node) ? isExpanded(node) : undefined"
    >
      <div
        class="domain-node"
        :class="{
          'is-selected': selectedDomainId === node.id,
          'has-picked': selectedCount(node) > 0,
        }"
      >
        <button
          v-if="hasChildren(node)"
          type="button"
          class="domain-node__toggle"
          :aria-label="`${isExpanded(node) ? 'Collapse' : 'Expand'} ${node.name}`"
          :disabled="disabled"
          @click.stop="emit('toggleExpand', node.id)"
        >
          <ChevronDown v-if="isExpanded(node)" :size="14" />
          <ChevronRight v-else :size="14" />
        </button>
        <span v-else class="domain-node__spacer" aria-hidden="true"></span>

        <button
          type="button"
          class="domain-node__select"
          :title="node.fullyQualifiedName"
          :disabled="disabled"
          @click="emit('select', node)"
        >
          <span class="domain-node__icon" aria-hidden="true">
            <Globe v-if="depth === 0" :size="14" />
            <FolderOpen v-else-if="selectedDomainId === node.id || isExpanded(node)" :size="14" />
            <Folder v-else :size="14" />
          </span>
          <span class="domain-node__label">{{ node.name }}</span>
          <span class="domain-node__counts">
            <span
              v-if="selectedCount(node) > 0"
              class="domain-node__picked"
              :title="`${selectedCount(node)} dataset(s) selected in ${node.name}`"
            >
              {{ selectedCount(node) }}
            </span>
            <span
              class="domain-node__total"
              :title="`${node.datasetCount} dataset(s) in ${node.name}`"
            >
              {{ node.datasetCount }}
            </span>
          </span>
        </button>
      </div>

      <OpenMetadataDomainTree
        v-if="hasChildren(node) && isExpanded(node)"
        :nodes="node.children"
        :selected-domain-id="selectedDomainId"
        :expanded-ids="expandedIds"
        :selected-count-by-domain="selectedCountByDomain"
        :depth="depth + 1"
        :disabled="disabled"
        @select="emit('select', $event)"
        @toggle-expand="emit('toggleExpand', $event)"
      />
    </li>
  </ul>
</template>

<style scoped>
.domain-tree {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.domain-tree--nested {
  margin-left: 11px;
  padding-left: 8px;
  border-left: 1px dashed #d8e0ee;
  margin-top: 2px;
}

.domain-tree__item {
  display: flex;
  flex-direction: column;
}

.domain-node {
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: 9px;
  padding: 2px;
  transition:
    background 0.14s ease,
    box-shadow 0.14s ease;
}

.domain-node:hover {
  background: #f3f5fc;
}

.domain-node.is-selected {
  background: linear-gradient(180deg, #eef2ff 0%, #e7ecff 100%);
  box-shadow: inset 0 0 0 1px rgba(129, 140, 248, 0.45);
}

.domain-node__toggle {
  display: grid;
  place-items: center;
  width: 22px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  flex-shrink: 0;
  transition:
    background 0.12s ease,
    color 0.12s ease;
}

.domain-node__toggle:hover:not(:disabled) {
  background: rgba(79, 70, 229, 0.08);
  color: var(--accent-strong);
}

.domain-node__spacer {
  width: 22px;
  height: 26px;
  flex-shrink: 0;
}

.domain-node__select {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 30px;
  padding: 4px 8px 4px 4px;
  border: none;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  color: var(--text-secondary);
}

.domain-node.is-selected .domain-node__select {
  color: var(--accent-strong);
}

.domain-node__icon {
  display: grid;
  place-items: center;
  color: var(--text-subtle);
  flex-shrink: 0;
}

.domain-node.is-selected .domain-node__icon {
  color: var(--accent);
}

.domain-node__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 600;
}

.domain-node.is-selected .domain-node__label {
  font-weight: 700;
}

.domain-node__counts {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.domain-node__picked {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.domain-node__total {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: #edf1f8;
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.domain-node.is-selected .domain-node__total {
  background: rgba(255, 255, 255, 0.85);
  color: var(--accent-strong);
}
</style>
