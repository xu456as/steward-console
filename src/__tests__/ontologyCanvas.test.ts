// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ModelingCanvas from '@/components/ontology/ModelingCanvas.vue'
import OntologiesView from '@/views/OntologiesView.vue'
import { useOntologyStore } from '@/stores/ontology'
import { resetMockStudioState } from '@/api/mock/studioApiMock'
import type { OntologyDraft } from '@shared'

const sampleDraft: OntologyDraft = {
  objects: [
    {
      id: 'obj_loan',
      apiName: 'loan',
      displayName: 'Loan',
      description: 'Loan contract',
      synonyms: [],
      binding: {
        primaryTableFqn: 'prod_pg.core_bank.lending.loans',
        rowFilterSql: '',
        extensionTables: [],
      },
      properties: [
        {
          id: 'p1',
          apiName: 'loan_id',
          displayName: 'Loan ID',
          dataType: 'STRING',
          description: '',
          isPrimaryKey: true,
          isTitle: true,
          synonyms: [],
          enumDescriptions: [],
          binding: null,
        },
      ],
      position: { x: 80, y: 80 },
    },
    {
      id: 'obj_customer',
      apiName: 'customer',
      displayName: 'Customer',
      description: 'Borrower',
      synonyms: [],
      binding: null,
      properties: [],
      position: { x: 420, y: 80 },
    },
  ],
  links: [
    {
      id: 'lnk_1',
      apiName: 'borrowed_by',
      displayName: 'Borrowed By',
      sourceObjectId: 'obj_loan',
      targetObjectId: 'obj_customer',
      direction: 'directed',
      cardinality: '1:N',
      description: '',
      binding: null,
    },
  ],
  metrics: [],
  businessFilters: [],
}

describe('ModelingCanvas', () => {
  it('renders compact Object nodes showing only displayName and labeled directed Link edges with cardinality', async () => {
    const wrapper = mount(ModelingCanvas, {
      props: {
        draft: sampleDraft,
        selectedObjectId: 'obj_loan',
        selectedLinkId: null,
      },
    })

    const cards = wrapper.findAll('.object-card')
    expect(cards).toHaveLength(2)
    expect(cards[0].text().trim()).toBe('Loan')
    expect(cards[0].classes()).toContain('is-bound')
    expect(cards[0].text()).not.toContain('lending.loans')
    expect(cards[0].text()).not.toContain('Loan ID')
    expect(cards[0].text()).not.toContain('Title')
    expect(cards[1].text().trim()).toBe('Customer')
    expect(cards[1].classes()).toContain('is-unbound')

    const edgeLabels = wrapper.findAll('.edge-label')
    expect(edgeLabels).toHaveLength(1)
    expect(edgeLabels[0].text()).toContain('Borrowed By')
    expect(edgeLabels[0].text()).toContain('1:N')
    expect(edgeLabels[0].classes()).toContain('is-unbound')
    expect(wrapper.find('.edge-path').classes()).toContain('is-unbound')
    expect(wrapper.find('.canvas-legend').text()).toContain('Bound')
    expect(wrapper.find('.canvas-legend').text()).toContain('Unbound')

    await cards[1].trigger('click')
    expect(wrapper.emitted('selectObject')?.[0]).toEqual(['obj_customer'])

    await edgeLabels[0].trigger('click')
    expect(wrapper.emitted('selectLink')?.[0]).toEqual(['lnk_1'])

    await wrapper.find('.canvas-stage').trigger('click')
    expect(wrapper.emitted('clearSelection')).toHaveLength(1)

    // Non-empty canvas shows "Selected DataSets" to the left of canvas controls (and not "Button-Up Modeling")
    const datasetsBtn = wrapper.find('.datasets-btn')
    expect(datasetsBtn.exists()).toBe(true)
    expect(datasetsBtn.text().trim()).toBe('Selected DataSets')
    expect(wrapper.find('.canvas-empty__cta').exists()).toBe(false)
    await datasetsBtn.trigger('click')
    expect(wrapper.emitted('runInferring')).toHaveLength(1)
  })

  it('shows "Button-Up Modeling" inside the empty canvas state and hides "Selected DataSets"', async () => {
    const emptyDraft: OntologyDraft = {
      objects: [],
      links: [],
      metrics: [],
      businessFilters: [],
    }
    const wrapper = mount(ModelingCanvas, {
      props: {
        draft: emptyDraft,
      },
    })

    expect(wrapper.find('.datasets-btn').exists()).toBe(false)
    const ctaBtn = wrapper.find('.canvas-empty .canvas-empty__cta')
    expect(ctaBtn.exists()).toBe(true)
    expect(ctaBtn.text().trim()).toBe('Button-Up Modeling')

    await ctaBtn.trigger('click')
    expect(wrapper.emitted('runInferring')).toHaveLength(1)
  })

  it('drags an Object card via window mouse events and persists position through reactive Pinia store', async () => {
    const wrapper = mount(ModelingCanvas, {
      props: {
        draft: sampleDraft,
        selectedObjectId: null,
        selectedLinkId: null,
      },
    })

    const firstCard = wrapper.findAll('.object-card')[0]
    await firstCard.trigger('mousedown', { button: 0, clientX: 100, clientY: 100 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 220, clientY: 160 }))
    await wrapper.vm.$nextTick()

    expect(firstCard.attributes('style')).toContain('left: 200px')
    expect(firstCard.attributes('style')).toContain('top: 140px')

    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 220, clientY: 160 }))
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('moveObject')?.[0]).toEqual([{ objectId: 'obj_loan', x: 200, y: 140 }])
    expect(wrapper.emitted('selectObject')).toBeUndefined()

    // Verify Pinia store upsertObject handles reactive Proxy objects without DataCloneError
    resetMockStudioState()
    setActivePinia(createPinia())
    const store = useOntologyStore()
    await store.loadWorkspace('ws_aml')
    const target = store.activeWorkspace!.draft.objects[0]
    await store.upsertObject({ ...target, position: { x: 240, y: 180 } })
    expect(store.saveError).toBeNull()
    expect(store.activeWorkspace!.draft.objects[0].position).toEqual({ x: 240, y: 180 })
  })

  it('opens the Split StructuredEditors panel on the right when clicking a Canvas node and closes it on dismiss', async () => {
    resetMockStudioState()
    const pinia = createPinia()
    setActivePinia(pinia)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/ontologies/:workspaceId', component: OntologiesView },
        { path: '/ontologies', component: OntologiesView },
      ],
    })
    await router.push('/ontologies/ws_aml')
    await router.isReady()

    const wrapper = mount(OntologiesView, {
      global: {
        plugins: [pinia, router],
      },
    })
    await flushPromises()
    await new Promise((r) => setTimeout(r, 260))
    await flushPromises()

    // Versions button is placed as an icon-only button right after delete in the title row
    const titleIconButtons = wrapper.findAll('.title-row .icon-action')
    expect(titleIconButtons).toHaveLength(3)
    expect(titleIconButtons[1].attributes('title')).toBe('Delete workspace')
    expect(titleIconButtons[2].attributes('title')).toBe('Versions')
    expect(titleIconButtons[2].text().trim()).toBe('')

    const headerControlsText = wrapper.find('.studio-header__controls').text()
    expect(headerControlsText).not.toContain('Canvas')
    expect(headerControlsText).not.toContain('Split')
    expect(headerControlsText).not.toContain('Tables')
    expect(headerControlsText).not.toContain('Skills')
    expect(headerControlsText).not.toContain('Versions')
    expect(headerControlsText).not.toContain('Schema Inferring')
    expect(headerControlsText).toContain('Top-down refine')

    // Clicking the Versions icon toggles Versions view, hides top header controls, closes Top-down refine, and shows the version's Canvas snapshot
    expect(wrapper.find('.copilot-panel').exists()).toBe(true)
    await titleIconButtons[2].trigger('click')
    await flushPromises()
    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--versions')
    expect(titleIconButtons[2].classes()).toContain('is-active')
    expect(wrapper.find('.studio-header__controls').exists()).toBe(false)
    expect(wrapper.find('.copilot-panel').exists()).toBe(false)

    // Version Canvas snapshot renders objects (draggable locally, without Semantic & Binding Diff) and opens snapshot detail inspector on node click
    expect(wrapper.find('.versions-panel').text()).not.toContain('Semantic & Binding Diff')
    const versionCanvas = wrapper.find('.version-canvas-pane')
    expect(versionCanvas.exists()).toBe(true)
    expect(versionCanvas.find('.canvas-view-switch').exists()).toBe(false)
    expect(versionCanvas.find('.datasets-btn').exists()).toBe(false)
    const verCustomerCard = versionCanvas
      .findAll('.object-card')
      .find((card) => card.text().trim() === 'Customer')
    expect(verCustomerCard).toBeDefined()

    // Dragging a node in Version Canvas repositions it smoothly
    const initialStyle = verCustomerCard!.attributes('style') ?? ''
    await verCustomerCard!.trigger('mousedown', { button: 0, clientX: 100, clientY: 100 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, clientY: 140 }))
    await wrapper.vm.$nextTick()
    expect(verCustomerCard!.attributes('style')).not.toBe(initialStyle)
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 160, clientY: 140 }))
    await wrapper.vm.$nextTick()

    // Clicking a node opens snapshot detail inspector
    await verCustomerCard!.trigger('click')
    await verCustomerCard!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.snapshot-inspector').exists()).toBe(true)
    expect(wrapper.find('.snapshot-inspector').text()).toContain('Customer')

    // Clicking "Continue in Draft" returns to Draft Canvas and re-opens Top-down refine
    await wrapper.find('.open-draft-btn').trigger('click')
    await flushPromises()
    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--canvas')
    expect(wrapper.find('.studio-header__controls').exists()).toBe(true)
    expect(wrapper.find('.copilot-panel').exists()).toBe(true)

    // Defaults to Canvas view without the right StructuredEditors panel open
    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--canvas')
    expect(wrapper.find('.structured-panel').exists()).toBe(false)

    // Canvas node only shows displayName ("Customer")
    const customerCard = wrapper
      .findAll('.object-card')
      .find((card) => card.text().trim() === 'Customer')
    expect(customerCard).toBeDefined()

    // Clicking the node pops out the Split StructuredEditors panel on the right with Customer selected
    await customerCard!.trigger('click')
    await flushPromises()

    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--split')
    expect(wrapper.find('.structured-panel').exists()).toBe(true)

    // Top-level hierarchy inside Split panel has Models (active by default) and Bindings
    const sectionTabs = wrapper.findAll('.section-tab')
    expect(sectionTabs.map((t) => t.text().trim())).toEqual(['Models', 'Bindings'])
    expect(sectionTabs[0].classes()).toContain('is-active')
    expect(wrapper.find('.structured-panel').text()).toContain('Properties of Customer')

    // Switching to Bindings tab displays the physical catalog bindings editor
    await sectionTabs[1].trigger('click')
    await flushPromises()
    expect(sectionTabs[1].classes()).toContain('is-active')
    expect(wrapper.find('.bindings-panel').exists()).toBe(true)
    expect(wrapper.find('.bindings-panel').text()).toContain('Catalog Scope')

    // Switching back to Models restores Objects & Properties editor
    await sectionTabs[0].trigger('click')
    await flushPromises()
    expect(wrapper.find('.bindings-panel').exists()).toBe(false)
    expect(wrapper.find('.structured-panel').text()).toContain('Properties of Customer')

    // Closing the right panel returns to Canvas-only layout
    await wrapper.find('.editor-close-btn').trigger('click')
    await flushPromises()

    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--canvas')
    expect(wrapper.find('.structured-panel').exists()).toBe(false)

    // In-Canvas "Canvas|Tables" toggle switches from Canvas to Tables and back to Canvas
    const canvasToggle = wrapper.find('.canvas-view-switch')
    expect(canvasToggle.exists()).toBe(true)
    expect(canvasToggle.text().replace(/\s+/g, '')).toBe('Canvas|Tables')

    const canvasToggleBtns = canvasToggle.findAll('.view-switch-btn')
    expect(canvasToggleBtns[0].classes()).toContain('is-active')
    await canvasToggleBtns[1].trigger('click')
    await flushPromises()

    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--table')
    expect(wrapper.find('.canvas-pane').exists()).toBe(false)
    expect(wrapper.find('.structured-panel').exists()).toBe(true)

    const panelToggleBar = wrapper.find('.view-switch-bar')
    expect(panelToggleBar.exists()).toBe(true)
    const panelToggle = panelToggleBar.find('.panel-view-switch')
    expect(panelToggle.exists()).toBe(true)
    expect(panelToggle.text().replace(/\s+/g, '')).toBe('Canvas|Tables')
    expect(wrapper.find('.section-tabs .panel-view-switch').exists()).toBe(false)
    const panelToggleBtns = panelToggle.findAll('.view-switch-btn')
    expect(panelToggleBtns[1].classes()).toContain('is-active')

    await panelToggleBtns[0].trigger('click')
    await flushPromises()

    expect(wrapper.find('.studio-workspace').classes()).toContain('layout--canvas')
    expect(wrapper.find('.canvas-pane').exists()).toBe(true)
    expect(wrapper.find('.structured-panel').exists()).toBe(false)

    wrapper.unmount()
  })
})
