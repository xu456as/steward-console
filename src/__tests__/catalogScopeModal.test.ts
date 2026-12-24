// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import CatalogScopeModal from '@/components/ontology/CatalogScopeModal.vue'
import { resetMockStudioState } from '@/api/mock/studioApiMock'
import { mockCatalogTables } from '@/api/mock/studioData'

const amlTableFqns = mockCatalogTables
  .filter((t) => t.domainFqn?.startsWith('AML_Compliance.'))
  .map((t) => t.fullyQualifiedName)

const financeTableFqns = mockCatalogTables
  .filter((t) => t.domainFqn?.startsWith('Finance.'))
  .map((t) => t.fullyQualifiedName)

async function waitForCatalogLoad(): Promise<void> {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 260))
  await flushPromises()
}

describe('CatalogScopeModal — Domain-first & Dataset-granular selection', () => {
  beforeEach(() => {
    resetMockStudioState()
    setActivePinia(createPinia())
  })

  it('presents domains with tri-state checkboxes and collapsible domain cards by default', async () => {
    const wrapper = mount(CatalogScopeModal, {
      props: {
        selectedTables: [...amlTableFqns],
        primaryDomainFqn: 'AML_Compliance',
        mode: 'ai-draft',
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    await waitForCatalogLoad()

    expect(wrapper.text()).toContain('Select Domains & Datasets for Schema Inferring')

    // Left tree has tri-state checkboxes on All Domains and individual domains
    const allCheckbox = wrapper.find<HTMLInputElement>(
      'input[aria-label="Select all catalog domains"]',
    )
    expect(allCheckbox.exists()).toBe(true)
    expect(allCheckbox.element.checked).toBe(false)
    expect(allCheckbox.element.indeterminate).toBe(true)

    const amlTreeCheckbox = wrapper.find<HTMLInputElement>(
      'aside input[aria-label="Select domain AML Compliance"]',
    )
    expect(amlTreeCheckbox.element.checked).toBe(true)
    expect(amlTreeCheckbox.element.indeterminate).toBe(false)

    const financeTreeCheckbox = wrapper.find<HTMLInputElement>(
      'aside input[aria-label="Select domain Finance"]',
    )
    expect(financeTreeCheckbox.element.checked).toBe(false)
    expect(financeTreeCheckbox.element.indeterminate).toBe(false)

    // Right pane shows collapsible Domain Cards (collapsed initially when multiple domains are visible)
    const domainGroups = wrapper.findAll('.domain-group')
    expect(domainGroups.length).toBeGreaterThanOrEqual(7)
    expect(wrapper.findAll('.table-opt')).toHaveLength(0)

    // Footer highlights domain count alongside dataset count
    expect(wrapper.find('.picked-summary').text()).toContain('4 domains')
    expect(wrapper.find('.picked-summary').text()).toContain(
      `${amlTableFqns.length} dataset(s) selected`,
    )
  })

  it('selects and deselects entire domain subtrees from the domain tree and domain cards', async () => {
    const wrapper = mount(CatalogScopeModal, {
      props: {
        selectedTables: [...amlTableFqns],
        mode: 'ai-draft',
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    await waitForCatalogLoad()

    // Check Finance (Aggregate parent) in left tree -> selects all Finance child domains & tables
    await wrapper
      .find<HTMLInputElement>('aside input[aria-label="Select domain Finance"]')
      .trigger('change')

    expect(
      wrapper.find<HTMLInputElement>('aside input[aria-label="Select domain Finance"]').element
        .checked,
    ).toBe(true)
    expect(
      wrapper.find<HTMLInputElement>(
        '.domain-group input[aria-label="Select all datasets in Origination & Collateral"]',
      ).element.checked,
    ).toBe(true)
    expect(
      wrapper.find<HTMLInputElement>(
        '.domain-group input[aria-label="Select all datasets in Servicing & Risk Mart"]',
      ).element.checked,
    ).toBe(true)

    // Uncheck AML Compliance parent domain -> clears all AML datasets while keeping Finance
    await wrapper
      .find<HTMLInputElement>('aside input[aria-label="Select domain AML Compliance"]')
      .trigger('change')
    expect(
      wrapper.find<HTMLInputElement>('aside input[aria-label="Select domain AML Compliance"]')
        .element.checked,
    ).toBe(false)

    // Save emits only the Finance datasets
    await wrapper.find('.picker-foot .btn-primary').trigger('click')
    const emitted = wrapper.emitted('save')
    expect(emitted).toHaveLength(1)
    const saved = emitted![0][0] as string[]
    expect(saved.sort()).toEqual([...financeTableFqns].sort())
  })

  it('supports fine-grained dataset toggling inside an expanded domain with tri-state parent rollups', async () => {
    const wrapper = mount(CatalogScopeModal, {
      props: {
        selectedTables: [...amlTableFqns],
        mode: 'scope',
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    await waitForCatalogLoad()

    // Expand KYC & CDD domain card to reveal individual dataset checkboxes
    await wrapper.find('button[aria-label="Expand datasets in KYC & CDD"]').trigger('click')

    const kycDatasetCheckboxes = wrapper.findAll<HTMLInputElement>(
      '.domain-group.is-expanded .table-opt input[type="checkbox"]',
    )
    expect(kycDatasetCheckboxes.length).toBeGreaterThan(1)

    // Uncheck the first dataset in KYC & CDD
    await kycDatasetCheckboxes[0].trigger('change')

    // Domain card checkbox and left tree KYC & CDD + parent AML Compliance become indeterminate
    const kycCardAfterUncheck = wrapper.find<HTMLInputElement>(
      '.domain-group input[aria-label="Select all datasets in KYC & CDD"]',
    )
    expect(kycCardAfterUncheck.element.checked).toBe(false)
    expect(kycCardAfterUncheck.element.indeterminate).toBe(true)
    expect(wrapper.find('.domain-group.is-expanded .domain-state-pill').text()).toContain('Custom')

    const amlTreeAfterUncheck = wrapper.find<HTMLInputElement>(
      'aside input[aria-label="Select domain AML Compliance"]',
    )
    expect(amlTreeAfterUncheck.element.checked).toBe(false)
    expect(amlTreeAfterUncheck.element.indeterminate).toBe(true)

    expect(wrapper.find('.picked-summary').text()).toContain('3 full, 1 custom')

    // Clicking the indeterminate KYC & CDD domain checkbox selects all remaining datasets in KYC & CDD
    await kycCardAfterUncheck.trigger('change')
    const kycCardAfterRecheck = wrapper.find<HTMLInputElement>(
      '.domain-group input[aria-label="Select all datasets in KYC & CDD"]',
    )
    expect(kycCardAfterRecheck.element.checked).toBe(true)
    expect(kycCardAfterRecheck.element.indeterminate).toBe(false)
    expect(
      wrapper.find<HTMLInputElement>('aside input[aria-label="Select domain AML Compliance"]')
        .element.checked,
    ).toBe(true)
  })

  it('auto-expands datasets when focusing a single leaf domain, searching, or expanding all datasets', async () => {
    const wrapper = mount(CatalogScopeModal, {
      props: {
        selectedTables: [],
        mode: 'scope',
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    await waitForCatalogLoad()

    // Click "Expand all datasets" toggle
    expect(wrapper.find('.expand-all-btn').text()).toContain('Expand all datasets')
    await wrapper.find('.expand-all-btn').trigger('click')
    expect(wrapper.findAll('.table-opt').length).toBe(mockCatalogTables.length)
    expect(wrapper.find('.expand-all-btn').text()).toContain('Collapse datasets')

    // Collapse back
    await wrapper.find('.expand-all-btn').trigger('click')
    expect(wrapper.findAll('.table-opt')).toHaveLength(0)

    // Search by domain name -> matches domain datasets and auto-expands
    await wrapper.find('.search-wrap input').setValue('Lending')
    await wrapper.find('.picker-toolbar .btn-secondary').trigger('click')
    await waitForCatalogLoad()
    expect(wrapper.findAll('.domain-group')).toHaveLength(2)
    expect(wrapper.findAll('.table-opt').length).toBe(financeTableFqns.length)

    // Clear search
    await wrapper.find('.search-clear-btn').trigger('click')
    await waitForCatalogLoad()

    // Clicking a leaf domain in the left tree focuses and auto-expands its datasets
    const crmRow = wrapper
      .findAll('.picker-tree .tree-row')
      .find((row) => row.text().includes('CRM Master'))
    expect(crmRow).toBeDefined()
    await crmRow!.trigger('click')
    await waitForCatalogLoad()

    expect(wrapper.findAll('.domain-group')).toHaveLength(1)
    expect(wrapper.findAll('.table-opt').length).toBeGreaterThan(0)
  })
})
