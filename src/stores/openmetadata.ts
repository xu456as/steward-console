import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  CatalogDomainNode,
  CatalogServiceNode,
  CatalogTableDetail,
  CatalogTableSummary,
  OpenMetadataConfigResponse,
  OpenMetadataTestResult,
  SaveOpenMetadataConfigInput,
} from '@shared'
import { studioApi, type CatalogTableSearchParams } from '@/api/studioApi'

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected error'
}

export const useOpenMetadataStore = defineStore('openmetadata', () => {
  const config = ref<OpenMetadataConfigResponse | null>(null)
  const configLoading = ref(false)
  const configSaving = ref(false)
  const testing = ref(false)
  const configError = ref<string | null>(null)
  const testResult = ref<OpenMetadataTestResult | null>(null)

  const domains = ref<CatalogDomainNode[]>([])
  const services = ref<CatalogServiceNode[]>([])
  const treeLoading = ref(false)
  const treeError = ref<string | null>(null)

  const tables = ref<CatalogTableSummary[]>([])
  const tablesTotal = ref(0)
  const nextCursor = ref<string | null>(null)
  const tablesLoading = ref(false)
  const tablesError = ref<string | null>(null)

  const tableDetailCache = ref<Record<string, CatalogTableDetail>>({})
  const selectedTableFqn = ref<string | null>(null)
  const detailLoading = ref(false)
  const detailError = ref<string | null>(null)

  async function loadConfig(): Promise<void> {
    configLoading.value = true
    configError.value = null
    try {
      const cfg = await studioApi.getOpenMetadataConfig()
      config.value = cfg
      if (cfg.lastTestResult) {
        testResult.value = cfg.lastTestResult
      }
    } catch (err) {
      configError.value = errMsg(err)
    } finally {
      configLoading.value = false
    }
  }

  async function saveConfig(input: SaveOpenMetadataConfigInput): Promise<OpenMetadataConfigResponse> {
    configSaving.value = true
    configError.value = null
    try {
      const saved = await studioApi.saveOpenMetadataConfig(input)
      config.value = saved
      return saved
    } catch (err) {
      configError.value = errMsg(err)
      throw err
    } finally {
      configSaving.value = false
    }
  }

  async function testConnection(
    override?: SaveOpenMetadataConfigInput,
  ): Promise<OpenMetadataTestResult> {
    testing.value = true
    configError.value = null
    try {
      const res = await studioApi.testOpenMetadataConnection(override)
      testResult.value = res
      await loadConfig()
      return res
    } catch (err) {
      configError.value = errMsg(err)
      throw err
    } finally {
      testing.value = false
    }
  }

  async function loadCatalogTree(): Promise<void> {
    treeLoading.value = true
    treeError.value = null
    try {
      const res = await studioApi.getCatalogTree()
      domains.value = res.domains
      services.value = res.services
    } catch (err) {
      treeError.value = errMsg(err)
    } finally {
      treeLoading.value = false
    }
  }

  async function searchTables(
    params: CatalogTableSearchParams = {},
    append = false,
  ): Promise<void> {
    tablesLoading.value = true
    tablesError.value = null
    try {
      const res = await studioApi.listCatalogTables(params)
      tables.value = append ? [...tables.value, ...res.items] : res.items
      tablesTotal.value = res.total
      nextCursor.value = res.paging.after
    } catch (err) {
      tablesError.value = errMsg(err)
    } finally {
      tablesLoading.value = false
    }
  }

  async function selectTable(fqn: string, force = false): Promise<CatalogTableDetail | null> {
    selectedTableFqn.value = fqn
    if (!force && tableDetailCache.value[fqn]) {
      return tableDetailCache.value[fqn]
    }
    detailLoading.value = true
    detailError.value = null
    try {
      const detail = await studioApi.getCatalogTableDetail(fqn)
      tableDetailCache.value[fqn] = detail
      return detail
    } catch (err) {
      detailError.value = errMsg(err)
      return null
    } finally {
      detailLoading.value = false
    }
  }

  return {
    config,
    configLoading,
    configSaving,
    testing,
    configError,
    testResult,
    domains,
    services,
    treeLoading,
    treeError,
    tables,
    tablesTotal,
    nextCursor,
    tablesLoading,
    tablesError,
    tableDetailCache,
    selectedTableFqn,
    detailLoading,
    detailError,
    loadConfig,
    saveConfig,
    testConnection,
    loadCatalogTree,
    searchTables,
    selectTable,
  }
})
