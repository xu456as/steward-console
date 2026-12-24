// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { CUSTOM_OPTION_ID, CUSTOM_OPTION_LABEL, ensureCustomOption } from '@shared'
import CopilotPanel from '@/components/ontology/CopilotPanel.vue'

describe('CopilotPanel Multiple-Choice Question Card', () => {
  it('renders custom free-text input when Other: Custom specification is chosen and submits answer', async () => {
    const q = ensureCustomOption({
      id: 'q1',
      prompt: 'Choose join key for Loan -> Customer',
      multiSelect: false,
      category: 'binding',
      answered: false,
      selectedOptionIds: [],
      customText: '',
      options: [{ id: 'opt1', label: 'customer_id', description: 'Direct FK', recommended: true, isCustom: false }],
    })

    const wrapper = mount(CopilotPanel, {
      props: {
        loading: false,
        selectedTableCount: 4,
        session: {
          workspaceId: 'ws_1',
          clusters: [],
          updatedAt: '2026-12-22T09:00:00Z',
          messages: [
            {
              id: 'm1',
              role: 'assistant',
              content: 'Please clarify join key:',
              createdAt: '2026-12-22T09:00:00Z',
              questions: [q],
              proposalBatchId: null,
              toolEvents: [],
            },
          ],
        },
      },
    })

    expect(wrapper.text()).toContain(CUSTOM_OPTION_LABEL)
    expect(wrapper.find('.mc-custom-input').exists()).toBe(false)

    // Pick final option (Other: Custom specification)
    const inputs = wrapper.findAll('.mc-opt input')
    await inputs[inputs.length - 1].trigger('change')

    const customTextarea = wrapper.find('.mc-custom-input')
    expect(customTextarea.exists()).toBe(true)
    await customTextarea.setValue('Use borrower_party_id instead')

    await wrapper.find('.mc-submit-btn').trigger('click')
    const emitted = wrapper.emitted('sendTurn')?.[0]?.[0] as {
      answers: Array<{ questionId: string; selectedOptionIds: string[]; customText: string }>
    }
    expect(emitted.answers[0]).toEqual({
      questionId: 'q1',
      selectedOptionIds: [CUSTOM_OPTION_ID],
      customText: 'Use borrower_party_id instead',
    })
  })

  it('renders live DataAgent streaming text, tool/subagent steps, and emits cancelTurn on stop', async () => {
    const wrapper = mount(CopilotPanel, {
      props: {
        loading: true,
        selectedTableCount: 3,
        streamingText: 'Inspecting join keys…',
        liveSteps: [
          {
            id: 'sub_1',
            kind: 'subagent',
            name: 'om-catalog-explorer',
            status: 'completed',
            summary: 'Loaded table lineage',
          },
          {
            id: 'tc_1',
            kind: 'tool',
            name: 'emit_modeling_proposal',
            status: 'running',
            summary: 'Running tool…',
          },
        ],
        session: {
          workspaceId: 'ws_1',
          clusters: [],
          updatedAt: '2026-12-22T09:00:00Z',
          messages: [],
        },
      },
    })

    expect(wrapper.text()).toContain('Inspecting join keys…')
    expect(wrapper.text()).toContain('om-catalog-explorer')
    expect(wrapper.text()).toContain('emit_modeling_proposal')

    await wrapper.find('.stop-btn').trigger('click')
    expect(wrapper.emitted('cancelTurn')).toHaveLength(1)
  })

  it('renders quick-action chips, expandable tool traces, and inline pending proposal actions', async () => {
    const wrapper = mount(CopilotPanel, {
      props: {
        loading: false,
        selectedTableCount: 4,
        draftObjectCount: 2,
        draftLinkCount: 1,
        pendingProposal: {
          id: 'batch_1',
          workspaceId: 'ws_1',
          source: 'copilot_refinement',
          summary: 'Proposed links',
          createdAt: '2026-12-23T00:00:00Z',
          items: [
            {
              id: 'item_1',
              entityType: 'link',
              changeType: 'add',
              targetId: 'lnk_1',
              parentObjectId: null,
              title: 'Add Link Loan -> Collateral',
              rationale: 'FK join',
              before: null,
              after: {},
              status: 'pending',
            },
          ],
        },
        session: {
          workspaceId: 'ws_1',
          clusters: [],
          updatedAt: '2026-12-23T00:00:00Z',
          messages: [
            {
              id: 'm1',
              role: 'assistant',
              content: 'Discovered 1 link.',
              createdAt: '2026-12-23T00:00:00Z',
              questions: [],
              proposalBatchId: 'batch_1',
              toolEvents: [
                {
                  id: 'te_1',
                  kind: 'tool',
                  name: 'discover_fk_and_bridge_links',
                  status: 'completed',
                  summary: 'Matched 1 verified FK link',
                },
              ],
            },
          ],
        },
      },
    })

    // Expandable tool trace shows summary on toggle
    expect(wrapper.find('.trace-detail-list').exists()).toBe(false)
    await wrapper.find('.trace-toggle-btn').trigger('click')
    expect(wrapper.find('.trace-detail-list').text()).toContain('Matched 1 verified FK link')

    // Inline pending proposal banner displays Link count and emits acceptAllProposals
    expect(wrapper.find('.proposal-pill-bar').text()).toContain('1 Links')
    await wrapper.find('.proposal-pill-bar__btn').trigger('click')
    expect(wrapper.emitted('acceptAllProposals')).toHaveLength(1)

    // Quick action chip emits sendTurn
    const linkChip = wrapper.findAll('.quick-chip').find((b) => b.text().includes('Discover Missing Links'))
    expect(linkChip).toBeDefined()
    await linkChip!.trigger('click')
    const sent = wrapper.emitted('sendTurn')?.[0]?.[0] as { message?: string }
    expect(sent.message).toContain('Link')
  })

  it('opens the @ mention popover with EKB option, attaches @EKB chip, emits sources: [ekb], and renders @EKB badge on user messages', async () => {
    const wrapper = mount(CopilotPanel, {
      props: {
        loading: false,
        selectedTableCount: 4,
        session: {
          workspaceId: 'ws_aml',
          clusters: [],
          updatedAt: '2026-12-23T00:00:00Z',
          messages: [
            {
              id: 'm_ekb_user',
              role: 'user',
              content: 'Model FinCEN near-CTR structuring thresholds',
              createdAt: '2026-12-23T00:00:00Z',
              questions: [],
              proposalBatchId: null,
              toolEvents: [],
              sources: ['ekb'],
            },
          ],
        },
      },
    })

    // Existing user message with EKB source renders @EKB badge
    expect(wrapper.find('.msg-source-badge').text()).toContain('@EKB')

    const input = wrapper.find('.copilot-composer input')
    expect(wrapper.find('.mention-popover').exists()).toBe(false)

    // Typing "@" opens the EKB mention popover
    await input.setValue('@')
    await input.trigger('input')
    expect(wrapper.find('.mention-popover').exists()).toBe(true)
    expect(wrapper.find('.mention-option').text()).toContain('EKB')
    expect(wrapper.find('.mention-option').text()).toContain('Enterprise Knowledge Base')

    // Filtering with "@ek" keeps EKB visible; non-matching query shows empty state
    await input.setValue('@zzz')
    await input.trigger('input')
    expect(wrapper.find('.mention-popover__empty').exists()).toBe(true)

    await input.setValue('@ek')
    await input.trigger('input')
    expect(wrapper.find('.mention-option').exists()).toBe(true)

    // Pressing Enter selects EKB, closes popover, strips @ek, and attaches @EKB chip
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('.mention-popover').exists()).toBe(false)
    expect(wrapper.find('.source-chip--ekb').exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('')

    // Enter modeling instruction and submit
    await input.setValue('Search structuring thresholds and propose filters')
    await wrapper.find('.copilot-composer').trigger('submit')

    const emitted = wrapper.emitted('sendTurn')?.[0]?.[0] as {
      message?: string
      sources?: string[]
    }
    expect(emitted).toEqual({
      message: 'Search structuring thresholds and propose filters',
      sources: ['ekb'],
    })
    // Chip resets after sending
    expect(wrapper.find('.source-chip--ekb').exists()).toBe(false)
  })
})
