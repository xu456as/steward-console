import { ApiError, request } from './http'
import type { ConsoleApi } from './contract'
import type {
  BriefingContent,
  ConnectorMetadata,
  ConnectorMetadataInput,
  CreateExpertInput,
  CreateTaskInput,
  CreateTaskResult,
  ExpertDetail,
  ExpertSummary,
  ExtractConceptsResult,
  OpenMetadataDataset,
  OpenMetadataDomain,
  SchemaInferingConflict,
  SchemaInferingInput,
  SendMessageResult,
  TaskDetail,
  TaskSummary,
} from '@/types'

export const httpApi: ConsoleApi = {
  listTasks() {
    return request<TaskSummary[]>('/tasks')
  },
  listExperts() {
    return request<ExpertSummary[]>('/experts')
  },
  getTask(taskId) {
    return request<TaskDetail>(`/tasks/${encodeURIComponent(taskId)}`)
  },
  getExpert(expertId) {
    return request<ExpertDetail>(`/experts/${encodeURIComponent(expertId)}`)
  },
  createExpert(input: CreateExpertInput) {
    return request<ExpertDetail>('/experts', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  createTask(input: CreateTaskInput) {
    return request<CreateTaskResult>('/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  sendMessage(taskId, content) {
    return request<SendMessageResult>(`/tasks/${encodeURIComponent(taskId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    })
  },
  extractConcepts(taskId) {
    return request<ExtractConceptsResult>(
      `/tasks/${encodeURIComponent(taskId)}/extract-concepts`,
      { method: 'POST' },
    )
  },
  createBriefing(expertId) {
    return request<TaskSummary>(`/experts/${encodeURIComponent(expertId)}/briefing`, {
      method: 'POST',
    })
  },
  getBriefingPreview(expertId) {
    return request<BriefingContent>(
      `/experts/${encodeURIComponent(expertId)}/briefing/preview`,
    )
  },
  getBriefingMockup(expertId) {
    return request<TaskDetail>(
      `/experts/${encodeURIComponent(expertId)}/briefing/mockup`,
    )
  },
  createSchemaInfering(expertId) {
    return request<TaskSummary>(`/experts/${encodeURIComponent(expertId)}/schema-infering`, {
      method: 'POST',
    })
  },
  listOpenMetadataDomains() {
    return request<OpenMetadataDomain[]>('/openmetadata/domains')
  },
  listOpenMetadataDatasets(domainId) {
    return request<OpenMetadataDataset[]>(
      `/openmetadata/domains/${encodeURIComponent(domainId)}/datasets`,
    )
  },
  getSchemaInferingPreview(expertId, datasetIds) {
    return request<SchemaInferingConflict[]>(
      `/experts/${encodeURIComponent(expertId)}/schema-infering/preview`,
      {
        method: 'POST',
        body: JSON.stringify({ datasetIds }),
      },
    )
  },
  applySchemaInfering(expertId, input: SchemaInferingInput) {
    return request<ExpertDetail>(
      `/experts/${encodeURIComponent(expertId)}/schema-infering/apply`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    )
  },
  listConnectors() {
    return request<ConnectorMetadata[]>('/connectors')
  },
  createConnector(input: ConnectorMetadataInput) {
    return request<ConnectorMetadata>('/connectors', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  updateConnector(connectorId, input) {
    return request<ConnectorMetadata>(`/connectors/${encodeURIComponent(connectorId)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  },
  setConnectorPublished(connectorId, published) {
    return request<ConnectorMetadata>(
      `/connectors/${encodeURIComponent(connectorId)}/published`,
      {
        method: 'PATCH',
        body: JSON.stringify({ published }),
      },
    )
  },
}

export { ApiError }
