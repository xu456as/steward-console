// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import TopBar from '@/components/TopBar.vue'
import router from '@/router'
import { useHealthStore } from '@/stores/health'
import { studioApi } from '@/api/studioApi'

describe('Console shell navigation and live health status', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('exposes Ontologies, Agents (/agents), and OpenMetadata routes (no Task Templates or MCP Servers)', () => {
    const routeNames = router.getRoutes().map((r) => r.name).filter(Boolean)
    const routePaths = router.getRoutes().map((r) => r.path)

    expect(routePaths).toContain('/agents')
    expect(routeNames).toContain('task')
    expect(routeNames).not.toContain('task-templates')
    expect(routeNames).not.toContain('mcp-servers')
    expect(routePaths).not.toContain('/task-templates')
    expect(routePaths).not.toContain('/mcp-servers')
  })

  it('hides Ask Data from top navigation while keeping /agents directly accessible', async () => {
    vi.spyOn(studioApi, 'getHealth').mockResolvedValue({
      status: 'ok',
      service: 'steward-console-api',
      version: '0.2.0',
      timestamp: '2026-12-22T09:00:00.000Z',
      uptimeSeconds: 10,
      database: {
        connected: true,
        dialect: 'sqlite',
        latencyMs: 0.5,
        schemaVersion: 1,
      },
    })

    const testRouter = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/ontologies', name: 'ontologies-home', component: { template: '<div />' } },
        { path: '/ontologies/:workspaceId', name: 'domain', component: { template: '<div />' } },
        { path: '/agents', name: 'task', component: { template: '<div />' } },
        { path: '/openmetadata', name: 'connectors', component: { template: '<div />' } },
      ],
    })
    await testRouter.push('/ontologies/ws_loan')
    await testRouter.isReady()

    const healthStore = useHealthStore()
    await healthStore.checkHealth()

    const wrapper = mount(TopBar, {
      global: {
        plugins: [testRouter],
      },
    })

    const navLabels = wrapper.findAll('.topnav__item').map((el) => el.text().trim())
    expect(navLabels).toEqual(['Ontologies', 'OpenMetadata'])
    expect(navLabels).not.toContain('Ask Data')
    expect(wrapper.find('.brand-name').text()).toBe('Steward Console')
    expect(wrapper.find('.brand-sub').text()).toBe('Ontology Modeling Studio')

    // On /agents, hide Ontologies and OpenMetadata nav links and switch branding to Ask Data
    await testRouter.push('/agents')
    await flushPromises()
    expect(wrapper.find('.topnav').exists()).toBe(false)
    expect(wrapper.findAll('.topnav__item')).toHaveLength(0)
    expect(wrapper.find('.brand-name').text()).toBe('Ask Data')
    expect(wrapper.find('.brand-sub').text()).toBe('Conversational Data Analytics')

    const statusButton = wrapper.find('.topbar__status')
    expect(statusButton.classes()).toContain('is-connected')
    expect(statusButton.text()).toContain('Live · SQLite')
  })

  it('renders an actionable offline retry button when backend health check fails', async () => {
    const spy = vi
      .spyOn(studioApi, 'getHealth')
      .mockRejectedValueOnce(new Error('Network error — unable to reach the Steward API.'))
      .mockResolvedValueOnce({
        status: 'ok',
        service: 'steward-console-api',
        version: '0.2.0',
        timestamp: '2026-12-22T09:00:01.000Z',
        uptimeSeconds: 11,
        database: {
          connected: true,
          dialect: 'postgres',
          latencyMs: 2.1,
          schemaVersion: 1,
        },
      })

    const testRouter = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/ontologies', name: 'ontologies-home', component: { template: '<div />' } },
        { path: '/ontologies/:workspaceId', name: 'domain', component: { template: '<div />' } },
        { path: '/agents', name: 'task', component: { template: '<div />' } },
        { path: '/openmetadata', name: 'connectors', component: { template: '<div />' } },
      ],
    })
    await testRouter.push('/ontologies/ws_loan')
    await testRouter.isReady()

    const healthStore = useHealthStore()
    await healthStore.checkHealth()

    const wrapper = mount(TopBar, {
      global: {
        plugins: [testRouter],
      },
    })

    const statusButton = wrapper.find('.topbar__status')
    expect(statusButton.classes()).toContain('is-error')
    expect(statusButton.text()).toContain('Backend Offline')
    expect(statusButton.text()).toContain('Retry')

    await statusButton.trigger('click')
    await flushPromises()

    expect(spy).toHaveBeenCalledTimes(2)
    expect(statusButton.classes()).toContain('is-connected')
    expect(statusButton.text()).toContain('Live · PostgreSQL')
  })
})
