export type TaskKind = 'task' | 'briefing' | 'schema-infering'

export interface TaskSummary {
  id: string
  title: string
  kind: TaskKind
  expertId: string
  expertName: string
  createdAt: string
}

export interface ExpertSummary {
  id: string
  name: string
  description: string
}

export interface ConceptNode {
  id: string
  label: string
  x: number
  y: number
}

export interface ConceptEdge {
  source: string
  target: string
}

export interface GlossaryEntry {
  conceptId: string
  term: string
  meaning: string
}

export interface ExpertDetail extends ExpertSummary {
  expectation?: string
  glossaryCount: number
  linksCount: number
  nodes: ConceptNode[]
  edges: ConceptEdge[]
  glossary: GlossaryEntry[]
}

export interface CreateExpertInput {
  name: string
  expectation: string
}

export interface CreateTaskInput {
  requirement?: string
  expertId?: string
}

export interface CreateTaskResult {
  task: TaskSummary
  createdExpert?: ExpertSummary
}

export interface ChatMessage {
  id: string
  role: 'agent' | 'user'
  content: string
  createdAt: string
}

export interface TaskMetrics {
  expertId: string
  expertName: string
  glossaryCount: number
  linksCount: number
  tokenUsage: number
}

export interface OntologyOverview {
  summary: string
  strengths: string[]
  coreConcepts: string[]
}

export interface StatementGuidance {
  clear: string
  vague: string
  recommended: string[]
}

export interface BriefingContent {
  expertId: string
  expertName: string
  generatedAt: string
  ontology: OntologyOverview
  statementGuidance: StatementGuidance
}

export interface TaskDetail {
  summary: TaskSummary
  metrics: TaskMetrics
  messages: ChatMessage[]
  briefing: BriefingContent | null
}

export interface SendMessageResult {
  agentMessage: ChatMessage
  metrics: TaskMetrics
}

export interface ExtractConceptsResult {
  concepts: string[]
}

export interface SchemaInferingConflict {
  id: string
  conceptId: string
  term: string
  existingMeaning: string
  newMeaning: string
}

export type SchemaInferingDecision = 'existing' | 'new' | 'user'

export interface SchemaInferingResolution {
  conflictId: string
  decision: SchemaInferingDecision
  userMeaning?: string
}

export type OpenMetadataDomainType = 'Aggregate' | 'Consumer-aligned' | 'Source-aligned'

export interface OpenMetadataDomain {
  id: string
  name: string
  fullyQualifiedName: string
  description: string
  domainType: OpenMetadataDomainType
  owner: string
  parentId: string | null
  datasetCount: number
  children: OpenMetadataDomain[]
}

export type OpenMetadataDatasetType = 'Table' | 'View' | 'Topic' | 'Dashboard'

export interface OpenMetadataDataset {
  id: string
  name: string
  fullyQualifiedName: string
  domainId: string
  domainPath: string[]
  entityType: OpenMetadataDatasetType
  serviceName: string
  serviceType: string
  description: string
  owner: string
  columnCount: number
  columns: string[]
  updatedAt: string
}

export interface SchemaInferingInput {
  datasetIds: string[]
  resolutions: SchemaInferingResolution[]
}

export interface ConnectorMetadata {
  id: string
  name: string
  domain: string
  subDomain: string
  published: boolean
  updatedAt: string
}

export interface ConnectorMetadataInput {
  id: string
  name: string
  domain: string
  subDomain: string
  published: boolean
}
