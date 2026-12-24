import { z } from 'zod'
import {
  businessFilterSpecSchema,
  linkTypeBindingSchema,
  linkTypeSpecSchema,
  metricSpecSchema,
  objectTypeBindingSchema,
  objectTypeSpecSchema,
  propertyBindingSchema,
  propertySpecSchema,
  type OntologyDraft,
} from './ontology.js'

export const dataAgentRuntimeInfoSchema = z.object({
  ready: z.boolean(),
  model: z.string().default(''),
  plugins: z.array(z.string()).default([]),
  pluginInstalled: z.boolean().default(false),
  instanceId: z.string().default(''),
  entry: z.string().nullable().default(null),
  timeoutSeconds: z.number().nullable().default(null),
})
export type DataAgentRuntimeInfo = z.infer<typeof dataAgentRuntimeInfoSchema>

export const dataAgentConfigResponseSchema = z.object({
  configured: z.boolean(),
  baseUrl: z.string(),
  hasAuthToken: z.boolean(),
  maskedAuthToken: z.string(),
  timeoutMs: z.number().int().positive(),
  source: z.enum(['settings', 'env', 'none']),
  lastTestedAt: z.string().nullable(),
  lastTestOk: z.boolean().nullable(),
  lastTestMessage: z.string().nullable(),
  lastAgentInfo: dataAgentRuntimeInfoSchema.nullable().default(null),
})
export type DataAgentConfigResponse = z.infer<typeof dataAgentConfigResponseSchema>

export const saveDataAgentConfigInputSchema = z.object({
  baseUrl: z.string().trim().min(1, 'DataAgent service URL is required'),
  authToken: z.string().optional(),
  timeoutMs: z.number().int().min(5000).max(600000).optional(),
})
export type SaveDataAgentConfigInput = z.infer<typeof saveDataAgentConfigInputSchema>

export const dataAgentTestResultSchema = z.object({
  ok: z.boolean(),
  ready: z.boolean(),
  model: z.string(),
  plugins: z.array(z.string()).default([]),
  pluginInstalled: z.boolean().default(false),
  instanceId: z.string().default(''),
  latencyMs: z.number().nonnegative(),
  message: z.string(),
  checkedAt: z.string(),
})
export type DataAgentTestResult = z.infer<typeof dataAgentTestResultSchema>

export const proposalEntityTypeSchema = z.enum([
  'object',
  'property',
  'link',
  'metric',
  'businessFilter',
  'binding',
])
export type ProposalEntityType = z.infer<typeof proposalEntityTypeSchema>

export const proposalChangeTypeSchema = z.enum(['add', 'modify', 'delete'])
export type ProposalChangeType = z.infer<typeof proposalChangeTypeSchema>

export const proposalItemStatusSchema = z.enum(['pending', 'accepted', 'rejected'])
export type ProposalItemStatus = z.infer<typeof proposalItemStatusSchema>

export const proposalItemSchema = z.object({
  id: z.string().min(1),
  entityType: proposalEntityTypeSchema,
  changeType: proposalChangeTypeSchema,
  targetId: z.string().min(1),
  parentObjectId: z.string().nullable().default(null),
  bindingTargetKind: z.enum(['object', 'property', 'link']).nullable().optional(),
  title: z.string(),
  rationale: z.string().default(''),
  before: z.record(z.string(), z.unknown()).nullable().default(null),
  after: z.record(z.string(), z.unknown()).nullable().default(null),
  status: proposalItemStatusSchema.default('pending'),
})
export type ProposalItem = z.infer<typeof proposalItemSchema>

export const ontologyProposalBatchSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  source: z.enum(['initial_draft', 'copilot_refinement', 'cluster_draft']).default('initial_draft'),
  summary: z.string().default(''),
  createdAt: z.string(),
  items: z.array(proposalItemSchema),
})
export type OntologyProposalBatch = z.infer<typeof ontologyProposalBatchSchema>

const ENTITY_APPLY_PRIORITY: Record<ProposalEntityType, number> = {
  object: 1,
  property: 2,
  binding: 3,
  link: 4,
  metric: 5,
  businessFilter: 6,
}

/**
 * Pure deterministic reducer applying a single accepted ProposalItem onto an OntologyDraft.
 * Does not mutate the input draft.
 */
export function applyProposalItemToDraft(
  draft: OntologyDraft,
  item: ProposalItem,
): OntologyDraft {
  const next: OntologyDraft = structuredClone(draft)

  if (item.entityType === 'object') {
    if (item.changeType === 'delete') {
      next.objects = next.objects.filter((o) => o.id !== item.targetId)
      next.links = next.links.filter(
        (l) => l.sourceObjectId !== item.targetId && l.targetObjectId !== item.targetId,
      )
      next.businessFilters = next.businessFilters.filter((f) => f.objectTypeId !== item.targetId)
      return next
    }
    const parsedObj = objectTypeSpecSchema.parse(item.after)
    const idx = next.objects.findIndex((o) => o.id === parsedObj.id)
    if (idx >= 0) {
      next.objects[idx] = parsedObj
    } else {
      next.objects.push(parsedObj)
    }
    return next
  }

  if (item.entityType === 'property') {
    const parent = next.objects.find((o) => o.id === item.parentObjectId)
    if (!parent) {
      throw new Error(
        `Cannot apply property proposal "${item.title}": parent Object "${item.parentObjectId}" does not exist in Draft yet.`,
      )
    }
    if (item.changeType === 'delete') {
      parent.properties = parent.properties.filter((p) => p.id !== item.targetId)
      return next
    }
    const parsedProp = propertySpecSchema.parse(item.after)
    const idx = parent.properties.findIndex((p) => p.id === parsedProp.id)
    if (idx >= 0) parent.properties[idx] = parsedProp
    else parent.properties.push(parsedProp)
    return next
  }

  if (item.entityType === 'binding') {
    const kind = item.bindingTargetKind ?? (item.parentObjectId ? 'property' : 'object')
    if (kind === 'object') {
      const obj = next.objects.find((o) => o.id === item.targetId)
      if (!obj) throw new Error(`Target Object "${item.targetId}" not found for binding proposal.`)
      obj.binding =
        item.changeType === 'delete' || !item.after
          ? null
          : objectTypeBindingSchema.parse(item.after)
      return next
    }
    if (kind === 'property') {
      const obj = next.objects.find((o) => o.id === item.parentObjectId)
      const prop = obj?.properties.find((p) => p.id === item.targetId)
      if (!prop) throw new Error(`Target Property "${item.targetId}" not found for binding proposal.`)
      prop.binding =
        item.changeType === 'delete' || !item.after
          ? null
          : propertyBindingSchema.parse(item.after)
      return next
    }
    if (kind === 'link') {
      const link = next.links.find((l) => l.id === item.targetId)
      if (!link) throw new Error(`Target Link "${item.targetId}" not found for binding proposal.`)
      link.binding =
        item.changeType === 'delete' || !item.after
          ? null
          : linkTypeBindingSchema.parse(item.after)
      return next
    }
  }

  if (item.entityType === 'link') {
    if (item.changeType === 'delete') {
      next.links = next.links.filter((l) => l.id !== item.targetId)
      return next
    }
    const parsedLink = linkTypeSpecSchema.parse(item.after)
    const idx = next.links.findIndex((l) => l.id === parsedLink.id)
    if (idx >= 0) next.links[idx] = parsedLink
    else next.links.push(parsedLink)
    return next
  }

  if (item.entityType === 'metric') {
    if (item.changeType === 'delete') {
      next.metrics = next.metrics.filter((m) => m.id !== item.targetId)
      return next
    }
    const parsedMetric = metricSpecSchema.parse(item.after)
    const idx = next.metrics.findIndex((m) => m.id === parsedMetric.id)
    if (idx >= 0) next.metrics[idx] = parsedMetric
    else next.metrics.push(parsedMetric)
    return next
  }

  if (item.entityType === 'businessFilter') {
    if (item.changeType === 'delete') {
      next.businessFilters = next.businessFilters.filter((f) => f.id !== item.targetId)
      return next
    }
    const parsedFilter = businessFilterSpecSchema.parse(item.after)
    const idx = next.businessFilters.findIndex((f) => f.id === parsedFilter.id)
    if (idx >= 0) next.businessFilters[idx] = parsedFilter
    else next.businessFilters.push(parsedFilter)
    return next
  }

  return next
}

/**
 * Resolves either one item or all pending items in a batch, returning the updated Draft and Batch.
 */
export function resolveProposalBatch(
  draft: OntologyDraft,
  batch: OntologyProposalBatch,
  decision: { scope: 'single'; itemId: string; action: 'accept' | 'reject' } | { scope: 'all'; action: 'accept' | 'reject' },
): { draft: OntologyDraft; batch: OntologyProposalBatch } {
  const nextBatch: OntologyProposalBatch = structuredClone(batch)
  let nextDraft: OntologyDraft = structuredClone(draft)

  const targetItems =
    decision.scope === 'single'
      ? nextBatch.items.filter((i) => i.id === decision.itemId && i.status === 'pending')
      : nextBatch.items
          .filter((i) => i.status === 'pending')
          .sort((a, b) => ENTITY_APPLY_PRIORITY[a.entityType] - ENTITY_APPLY_PRIORITY[b.entityType])

  for (const item of targetItems) {
    if (decision.action === 'accept') {
      nextDraft = applyProposalItemToDraft(nextDraft, item)
      item.status = 'accepted'
    } else {
      item.status = 'rejected'
    }
  }

  return { draft: nextDraft, batch: nextBatch }
}
