import { ApiError } from '../http'
import type { ConsoleApi } from '../contract'
import type {
  BriefingContent,
  ChatMessage,
  ConnectorMetadata,
  ConnectorMetadataInput,
  CreateExpertInput,
  CreateTaskInput,
  CreateTaskResult,
  ExpertDetail,
  ExpertSummary,
  ExtractConceptsResult,
  GlossaryEntry,
  OpenMetadataDataset,
  OpenMetadataDomain,
  SchemaInferingConflict,
  SchemaInferingInput,
  SendMessageResult,
  TaskDetail,
  TaskSummary,
} from '@/types'
import {
  briefingMockupFixtures,
  buildTaskDetail,
  connectorFixtures,
  createBriefingForExpert,
  expertFixtures,
  glossaryTermsByExpertId,
  openMetadataDatasetFixtures,
  openMetadataDomainFixtures,
  schemaInferingNewMeanings,
  taskFixtures,
} from './data'

const experts = new Map<string, ExpertDetail>()
for (const expert of expertFixtures) {
  experts.set(expert.id, structuredClone(expert))
}

const tasks = new Map<string, TaskDetail>()
for (const fixture of taskFixtures) {
  const detail = buildTaskDetail(fixture)
  tasks.set(detail.summary.id, detail)
}

const briefingMockups = new Map<string, TaskDetail>()
for (const fixture of briefingMockupFixtures) {
  const detail = buildTaskDetail(fixture)
  briefingMockups.set(detail.summary.expertId, detail)
}

const connectors = new Map<string, ConnectorMetadata>()
for (const fixture of connectorFixtures) {
  connectors.set(fixture.id, structuredClone(fixture))
}

const openMetadataDomains: OpenMetadataDomain[] = structuredClone(openMetadataDomainFixtures)
const openMetadataDatasets: OpenMetadataDataset[] = structuredClone(openMetadataDatasetFixtures)

function findOpenMetadataDomain(
  nodes: OpenMetadataDomain[],
  domainId: string,
): OpenMetadataDomain | null {
  for (const node of nodes) {
    if (node.id === domainId) return node
    const nested = findOpenMetadataDomain(node.children, domainId)
    if (nested) return nested
  }
  return null
}

function collectDomainSubtreeIds(domain: OpenMetadataDomain): Set<string> {
  const ids = new Set<string>([domain.id])
  for (const child of domain.children) {
    for (const nestedId of collectDomainSubtreeIds(child)) {
      ids.add(nestedId)
    }
  }
  return ids
}

const CONNECTOR_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

const replyDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function findTask(taskId: string): TaskDetail {
  const task = tasks.get(taskId)
  if (!task) {
    throw new ApiError(`Task "${taskId}" was not found.`, 404)
  }
  return task
}

function findExpert(expertId: string): ExpertDetail {
  const expert = experts.get(expertId)
  if (!expert) {
    throw new ApiError(`Ontology "${expertId}" was not found.`, 404)
  }
  return expert
}

function findConnector(connectorId: string): ConnectorMetadata {
  const connector = connectors.get(connectorId)
  if (!connector) {
    throw new ApiError(`Connector "${connectorId}" was not found.`, 404)
  }
  return connector
}

function normalizeConnectorInput(input: ConnectorMetadataInput) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  const id = typeof input?.id === 'string' ? input.id.trim() : ''
  const domain = typeof input?.domain === 'string' ? input.domain.trim() : ''
  const subDomain = typeof input?.subDomain === 'string' ? input.subDomain.trim() : ''

  if (!name) {
    throw new ApiError('Connector name is required.', 400)
  }
  if (!domain) {
    throw new ApiError('Domain is required.', 400)
  }
  if (!subDomain) {
    throw new ApiError('Sub-domain is required.', 400)
  }

  return {
    id,
    name,
    domain,
    subDomain,
    published: Boolean(input.published),
  }
}

function toExpertSummary(expert: ExpertDetail): ExpertSummary {
  return { id: expert.id, name: expert.name, description: expert.description }
}

let taskSequence = 0

const ROUTING_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'need',
  'want',
  'help',
  'about',
  'into',
  'your',
  'please',
  'task',
  'expert',
  'review',
  'check',
  'rule',
  'rules',
  'what',
  'how',
  'can',
  'you',
  'are',
  'was',
  'were',
  'will',
  'would',
  'should',
  'could',
])

function addNewExpert(name: string, expectation: string): ExpertDetail {
  const id = createExpertId(name)
  const expert: ExpertDetail = {
    id,
    name,
    description: expectation,
    expectation,
    glossaryCount: 0,
    linksCount: 0,
    nodes: [],
    edges: [],
    glossary: [],
  }
  experts.set(id, expert)
  return expert
}

function deriveExpertName(requirement: string): string {
  const words = requirement.split(/[^A-Za-z0-9]+/).filter(Boolean)
  const meaningful = words
    .filter((word) => word.length > 1 && !ROUTING_STOP_WORDS.has(word.toLowerCase()))
    .slice(0, 3)
  if (meaningful.length > 0) {
    return meaningful
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  }
  const fallback = requirement.trim()
  if (!fallback) return 'New Ontology'
  return fallback.length > 16 ? `${fallback.slice(0, 16)}…` : fallback
}

function routeExpertByRequirement(requirement: string): ExpertDetail {
  const tokens = requirement
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !ROUTING_STOP_WORDS.has(token))

  const allExperts = Array.from(experts.values())
  let best = allExperts[0]
  let bestScore = -1

  for (const expert of allExperts) {
    const haystack = [
      expert.name,
      expert.description,
      expert.expectation ?? '',
      ...expert.glossary.map((entry) => `${entry.term} ${entry.meaning}`),
    ]
      .join(' ')
      .toLowerCase()
    const score = tokens.reduce(
      (total, token) => total + (haystack.includes(token) ? 1 : 0),
      0,
    )
    if (score > bestScore) {
      best = expert
      bestScore = score
    }
  }

  return best
}

function createExpertId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'expert'
  let candidate = slug
  let suffix = 2
  while (experts.has(candidate)) {
    candidate = `${slug}-${suffix}`
    suffix += 1
  }
  return candidate
}

function toTaskSummary(task: TaskDetail): TaskSummary {
  return { ...task.summary }
}

function findGlossaryMatches(expert: ExpertDetail, content: string): GlossaryEntry[] {
  const normalized = content.toLowerCase()
  return expert.glossary.filter((entry) => {
    const term = entry.term.toLowerCase().split(' (')[0]
    const keys = term.split(/\s+/)
    return keys.some((key) => key.length > 2 && normalized.includes(key))
  })
}

function findReferencedConnector(content: string): ConnectorMetadata | undefined {
  const normalized = content.toLowerCase()
  return Array.from(connectors.values()).find(
    (connector) =>
      normalized.includes(connector.id.toLowerCase()) ||
      normalized.includes(connector.name.toLowerCase()),
  )
}

function composeAgentReply(expert: ExpertDetail, content: string): string {
  const referenced = findReferencedConnector(content)
  const connectorPrefix = referenced
    ? `Referencing the ${referenced.name} connector (${referenced.id}) as the data channel. `
    : ''

  const matches = findGlossaryMatches(expert, content)
  if (matches.length > 0) {
    const primary = matches[0]
    const extra = matches.find((entry) => entry.conceptId !== primary.conceptId)
    const base = `${primary.term}: ${primary.meaning}`
    const answer = extra
      ? `${base} In the context of ${expert.name}, this connects directly to ${extra.term}, which covers how the two concepts interact in practice.`
      : `${base} Let me know if you want this traced to related ${expert.name} concepts on the map.`
    return connectorPrefix + answer
  }

  const examples = expert.glossary
    .slice(0, 2)
    .map((entry) => entry.term.split(' (')[0])
    .join(' or ')
  if (!examples) {
    return (
      connectorPrefix +
      `The ${expert.name} ontology does not have any concepts yet. Use Briefing or Schema Infering to build its knowledge base, then I can answer questions about it.`
    )
  }
  return (
    connectorPrefix +
    `Within the ${expert.name} ontology, I can help you unpack how concepts such as ${examples} shape the current task. Could you narrow down which aspect you would like assessed?`
  )
}

function estimateTokens(text: string): number {
  return Math.max(12, Math.round(text.trim().length / 4))
}

function buildExtractedConcepts(task: TaskDetail): string[] {
  if (task.summary.id === 'briefing-loan') {
    return ['Early Warning Pool']
  }
  if (task.summary.id === 'schema-infering-loan') {
    return ['Amortization Schedule', 'Commitment Fee', 'Benchmark Rate', 'Make-Whole Provision']
  }
  const terms = glossaryTermsByExpertId[task.summary.expertId]
  if (terms && terms.length >= 3) {
    return [terms[5] ?? terms[0], 'Amortization Schedule', 'Make-Whole Provision']
  }
  return ['Concept Candidate A', 'Concept Candidate B']
}

function buildSchemaConflicts(expert: ExpertDetail): SchemaInferingConflict[] {
  const refinements = schemaInferingNewMeanings[expert.id]
  if (refinements) {
    return refinements.flatMap((item) => {
      const entry = expert.glossary.find((itemEntry) => itemEntry.conceptId === item.conceptId)
      if (!entry) return []
      return [
        {
          id: item.conceptId,
          conceptId: item.conceptId,
          term: entry.term,
          existingMeaning: entry.meaning,
          newMeaning: item.newMeaning,
        },
      ]
    })
  }
  return expert.glossary.slice(0, 3).map((entry) => ({
    id: entry.conceptId,
    conceptId: entry.conceptId,
    term: entry.term,
    existingMeaning: entry.meaning,
    newMeaning: `A schema-derived refinement of ${entry.term.split(' (')[0]} inferred from the selected connector metadata.`,
  }))
}

function buildGenericBriefingMockup(expert: ExpertDetail): TaskDetail {
  const createdAt = new Date().toISOString()
  const firstTerm = expert.glossary[0]
  const messages: TaskDetail['messages'] = [
    {
      id: `briefing-${expert.id}-m1`,
      role: 'agent',
      content: `Briefing started for the ${expert.name} ontology. This ontology currently holds ${expert.glossaryCount} glossary terms and ${expert.linksCount} relationships.\n\nYou can either teach new business knowledge or quiz the ontology like an exam. I'll interpret each statement, check it against existing concepts for conflicts, and only persist new knowledge after you review and extract it.\n\nWhat would you like to do first?`,
      createdAt,
    },
  ]

  if (firstTerm) {
    messages.push(
      {
        id: `briefing-${expert.id}-m2`,
        role: 'user',
        content: `Quiz: What does ${firstTerm.term} mean in this ontology?`,
        createdAt,
      },
      {
        id: `briefing-${expert.id}-m3`,
        role: 'agent',
        content: `Answer: ${firstTerm.meaning}\n\nThis matches the ${expert.name} ontology's current glossary definition. Ready for the next question or statement.`,
        createdAt,
      },
    )
  }

  return {
    summary: {
      id: `briefing-${expert.id}`,
      title: `Briefing · ${expert.name}`,
      kind: 'briefing',
      expertId: expert.id,
      expertName: expert.name,
      createdAt,
    },
    metrics: {
      expertId: expert.id,
      expertName: expert.name,
      glossaryCount: expert.glossaryCount,
      linksCount: expert.linksCount,
      tokenUsage: 420,
    },
    messages,
    briefing: null,
  }
}

function createConceptIdFromTerm(term: string): string {
  const base = term
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || `concept-${Date.now()}`
}

export const mockApi: ConsoleApi = {
  async listTasks(): Promise<TaskSummary[]> {
    await replyDelay(120)
    return Array.from(tasks.values()).map(toTaskSummary)
  },

  async listExperts(): Promise<ExpertSummary[]> {
    await replyDelay(100)
    return Array.from(experts.values()).map(toExpertSummary)
  },

  async getTask(taskId: string): Promise<TaskDetail> {
    await replyDelay(180)
    return structuredClone(findTask(taskId))
  },

  async getExpert(expertId: string): Promise<ExpertDetail> {
    await replyDelay(160)
    return structuredClone(findExpert(expertId))
  },

  async createExpert(input: CreateExpertInput): Promise<ExpertDetail> {
    await replyDelay(320)
    const name = typeof input?.name === 'string' ? input.name.trim() : ''
    const expectation = typeof input?.expectation === 'string' ? input.expectation.trim() : ''

    if (!name) {
      throw new ApiError('Ontology name is required.', 400)
    }
    if (!expectation) {
      throw new ApiError('Expectation of this ontology is required.', 400)
    }

    return structuredClone(addNewExpert(name, expectation))
  },

  async createTask(input: CreateTaskInput): Promise<CreateTaskResult> {
    await replyDelay(420)
    const requirement = typeof input?.requirement === 'string' ? input.requirement.trim() : ''
    const requestedExpertId = typeof input?.expertId === 'string' ? input.expertId.trim() : ''

    if (!requirement && !requestedExpertId) {
      throw new ApiError('Provide an expectation or requirement, or select an ontology.', 400)
    }

    let expert: ExpertDetail
    let createdExpert: ExpertDetail | undefined
    let routedAutomatically = false

    if (requestedExpertId) {
      expert = findExpert(requestedExpertId)
    } else if (experts.size === 0) {
      createdExpert = addNewExpert(deriveExpertName(requirement), requirement)
      expert = createdExpert
    } else {
      expert = routeExpertByRequirement(requirement)
      routedAutomatically = true
    }

    const taskId = `task-${Date.now()}-${++taskSequence}`
    const createdAt = new Date().toISOString()
    const titleSource = requirement || `${expert.name} session`
    const title =
      titleSource.length > 56 ? `${titleSource.slice(0, 55).trimEnd()}…` : titleSource

    const summary: TaskSummary = {
      id: taskId,
      title,
      kind: 'task',
      expertId: expert.id,
      expertName: expert.name,
      createdAt,
    }

    const messages: ChatMessage[] = []
    if (requirement) {
      messages.push({
        id: `${taskId}-m1`,
        role: 'user',
        content: requirement,
        createdAt,
      })
      const intro = routedAutomatically
        ? `I've routed this task to the ${expert.name} ontology. `
        : `You're working with the ${expert.name} ontology. `
      messages.push({
        id: `${taskId}-m2`,
        role: 'agent',
        content: intro + composeAgentReply(expert, requirement),
        createdAt,
      })
    } else {
      messages.push({
        id: `${taskId}-m1`,
        role: 'agent',
        content: `You're working with the ${expert.name} ontology. Share what you would like to explore or accomplish in this task.`,
        createdAt,
      })
    }

    const detail: TaskDetail = {
      summary,
      metrics: {
        expertId: expert.id,
        expertName: expert.name,
        glossaryCount: expert.glossaryCount,
        linksCount: expert.linksCount,
        tokenUsage: 120,
      },
      messages,
      briefing: null,
    }
    tasks.set(taskId, detail)

    return {
      task: toTaskSummary(detail),
      createdExpert: createdExpert ? toExpertSummary(createdExpert) : undefined,
    }
  },

  async sendMessage(taskId: string, content: string): Promise<SendMessageResult> {
    const task = findTask(taskId)
    const trimmed = content.trim()
    if (!trimmed) {
      throw new ApiError('Message content cannot be empty.', 400)
    }

    const expert = experts.get(task.summary.expertId)
    if (!expert) {
      throw new ApiError(`Ontology "${task.summary.expertId}" was not found.`, 404)
    }

    const userMessage: ChatMessage = {
      id: `${taskId}-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    }
    task.messages.push(userMessage)

    await replyDelay(700)

    const replyText = composeAgentReply(expert, trimmed)
    const agentMessage: ChatMessage = {
      id: `${taskId}-a-${Date.now()}`,
      role: 'agent',
      content: replyText,
      createdAt: new Date().toISOString(),
    }
    task.messages.push(agentMessage)
    task.metrics.tokenUsage += estimateTokens(trimmed) + estimateTokens(replyText)

    return {
      agentMessage: { ...agentMessage },
      metrics: { ...task.metrics },
    }
  },

  async extractConcepts(taskId: string): Promise<ExtractConceptsResult> {
    const task = findTask(taskId)
    await replyDelay(650)
    return { concepts: buildExtractedConcepts(task) }
  },

  async createBriefing(expertId: string): Promise<TaskSummary> {
    const expert = findExpert(expertId)
    await replyDelay(800)

    const taskId = `briefing-${expertId}`
    const existing = tasks.get(taskId)
    if (existing) {
      return toTaskSummary(existing)
    }

    const createdAt = new Date().toISOString()
    const summary: TaskSummary = {
      id: taskId,
      title: `Briefing · ${expert.name}`,
      kind: 'briefing',
      expertId: expert.id,
      expertName: expert.name,
      createdAt,
    }
    const briefing = createBriefingForExpert(expert)

    const detail: TaskDetail = {
      summary,
      metrics: {
        expertId: expert.id,
        expertName: expert.name,
        glossaryCount: expert.glossaryCount,
        linksCount: expert.linksCount,
        tokenUsage: 320,
      },
      messages: [
        {
          id: `${taskId}-m1`,
          role: 'agent',
          content: `Briefing started for the ${expert.name} ontology. Share your first business statement in natural language — I'll interpret it, check it against the existing ontology for conflicts, and prepare any new glossary for extraction.`,
          createdAt,
        },
      ],
      briefing,
    }
    tasks.set(taskId, detail)
    return toTaskSummary(detail)
  },

  async getBriefingPreview(expertId: string): Promise<BriefingContent> {
    const expert = findExpert(expertId)
    await replyDelay(200)
    return createBriefingForExpert(expert)
  },

  async getBriefingMockup(expertId: string): Promise<TaskDetail> {
    const expert = findExpert(expertId)
    await replyDelay(350)
    const existing = briefingMockups.get(expertId)
    if (existing) return structuredClone(existing)
    return structuredClone(buildGenericBriefingMockup(expert))
  },

  async createSchemaInfering(expertId: string): Promise<TaskSummary> {
    const expert = findExpert(expertId)
    await replyDelay(700)

    const taskId = `schema-infering-${expertId}`
    const existing = tasks.get(taskId)
    if (existing) {
      return toTaskSummary(existing)
    }

    const createdAt = new Date().toISOString()
    const summary: TaskSummary = {
      id: taskId,
      title: `Schema Infering · ${expert.name}`,
      kind: 'schema-infering',
      expertId: expert.id,
      expertName: expert.name,
      createdAt,
    }

    const detail: TaskDetail = {
      summary,
      metrics: {
        expertId: expert.id,
        expertName: expert.name,
        glossaryCount: expert.glossaryCount,
        linksCount: expert.linksCount,
        tokenUsage: 180,
      },
      messages: [
        {
          id: `${taskId}-m1`,
          role: 'agent',
          content: `Schema infering started for the ${expert.name} ontology. Reference a published connector with @ to read its schema metadata — I'll infer candidate glossary terms and relationships for you to review and edit before conflicts are presented.`,
          createdAt,
        },
      ],
      briefing: null,
    }

    tasks.set(taskId, detail)
    return toTaskSummary(detail)
  },

  async listOpenMetadataDomains(): Promise<OpenMetadataDomain[]> {
    await replyDelay(220)
    return structuredClone(openMetadataDomains)
  },

  async listOpenMetadataDatasets(domainId: string): Promise<OpenMetadataDataset[]> {
    const domain = findOpenMetadataDomain(openMetadataDomains, domainId)
    if (!domain) {
      throw new ApiError(`OpenMetadata domain "${domainId}" was not found.`, 404)
    }
    await replyDelay(180)
    const subtreeIds = collectDomainSubtreeIds(domain)
    return structuredClone(
      openMetadataDatasets.filter((dataset) => subtreeIds.has(dataset.domainId)),
    )
  },

  async getSchemaInferingPreview(
    expertId: string,
    datasetIds: string[],
  ): Promise<SchemaInferingConflict[]> {
    if (!Array.isArray(datasetIds) || datasetIds.length === 0) {
      throw new ApiError('Select at least one OpenMetadata dataset to continue.', 400)
    }
    const expert = findExpert(expertId)
    await replyDelay(450)
    return structuredClone(buildSchemaConflicts(expert))
  },

  async applySchemaInfering(
    expertId: string,
    input: SchemaInferingInput,
  ): Promise<ExpertDetail> {
    if (!input?.datasetIds?.length) {
      throw new ApiError('Select at least one OpenMetadata dataset to continue.', 400)
    }
    const expert = findExpert(expertId)
    await replyDelay(550)
    const conflicts = buildSchemaConflicts(expert)
    const conflictMap = new Map(conflicts.map((conflict) => [conflict.id, conflict]))

    for (const resolution of input.resolutions ?? []) {
      const conflict = conflictMap.get(resolution.conflictId)
      if (!conflict || resolution.decision === 'existing') continue

      const meaning =
        resolution.decision === 'new'
          ? conflict.newMeaning
          : (resolution.userMeaning ?? '').trim()
      if (!meaning) continue

      const existing = expert.glossary.find((entry) => entry.conceptId === conflict.conceptId)
      if (existing) {
        existing.meaning = meaning
        continue
      }

      const conceptId = createConceptIdFromTerm(conflict.term)
      if (expert.glossary.some((entry) => entry.conceptId === conceptId)) continue
      expert.glossary.push({ conceptId, term: conflict.term, meaning })

      if (!expert.nodes.some((node) => node.id === conceptId)) {
        const index = expert.nodes.length
        const angle = (Math.PI * 2 * index) / Math.max(4, index + 2)
        const x = Math.round(Math.min(610, Math.max(80, 340 + Math.cos(angle) * 170)))
        const y = Math.round(Math.min(370, Math.max(70, 200 + Math.sin(angle) * 110)))
        expert.nodes.push({ id: conceptId, label: conflict.term.split(' (')[0], x, y })
        const root = expert.nodes[0]
        if (root) expert.edges.push({ source: root.id, target: conceptId })
        expert.glossaryCount += 1
        expert.linksCount += 1
      }
    }

    return structuredClone(expert)
  },

  async listConnectors(): Promise<ConnectorMetadata[]> {
    await replyDelay(140)
    return Array.from(connectors.values()).map((connector) => ({ ...connector }))
  },

  async createConnector(input: ConnectorMetadataInput): Promise<ConnectorMetadata> {
    await replyDelay(320)
    const normalized = normalizeConnectorInput(input)
    if (!normalized.id) {
      throw new ApiError('Connector ID is required.', 400)
    }
    if (!CONNECTOR_ID_PATTERN.test(normalized.id)) {
      throw new ApiError(
        'Connector ID may only contain letters, numbers, hyphens, and underscores.',
        400,
      )
    }
    if (connectors.has(normalized.id)) {
      throw new ApiError(`Connector ID "${normalized.id}" already exists.`, 409)
    }

    const connector: ConnectorMetadata = {
      ...normalized,
      updatedAt: new Date().toISOString(),
    }
    connectors.set(connector.id, connector)
    return { ...connector }
  },

  async updateConnector(
    connectorId: string,
    input: ConnectorMetadataInput,
  ): Promise<ConnectorMetadata> {
    await replyDelay(280)
    const existing = findConnector(connectorId)
    const normalized = normalizeConnectorInput(input)
    const updated: ConnectorMetadata = {
      ...existing,
      name: normalized.name,
      domain: normalized.domain,
      subDomain: normalized.subDomain,
      published: normalized.published,
      updatedAt: new Date().toISOString(),
    }
    connectors.set(connectorId, updated)
    return { ...updated }
  },

  async setConnectorPublished(connectorId: string, published: boolean): Promise<ConnectorMetadata> {
    await replyDelay(240)
    const existing = findConnector(connectorId)
    const updated: ConnectorMetadata = {
      ...existing,
      published: Boolean(published),
      updatedAt: new Date().toISOString(),
    }
    connectors.set(connectorId, updated)
    return { ...updated }
  },
}
