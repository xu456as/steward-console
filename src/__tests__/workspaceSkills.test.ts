// @vitest-environment jsdom
import { reactive } from 'vue'
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { WorkspaceSkill } from '@shared'
import WorkspaceSkillsModal from '@/components/ontology/WorkspaceSkillsModal.vue'
import CopilotPanel from '@/components/ontology/CopilotPanel.vue'

describe('WorkspaceSkillsModal and CopilotPanel skills integration', () => {
  it('allows creating, toggling, validating, and saving multiple workspace skills', async () => {
    const initialSkills = reactive<WorkspaceSkill[]>([
      {
        id: 'sk_1',
        name: 'Retail Lending Skill',
        description: 'Naming & join rules',
        content: '# Lending\nUse snake_case apiName.',
        enabled: true,
        sourceFilename: 'SKILL.md',
        updatedAt: '2026-12-23T00:00:00Z',
      },
    ])

    const wrapper = mount(WorkspaceSkillsModal, {
      props: {
        workspaceName: 'Retail Lending',
        skills: initialSkills,
      },
      global: {
        stubs: {
          Teleport: true,
        },
      },
    })

    expect(wrapper.text()).toContain('Retail Lending Skill')
    expect(wrapper.text()).toContain('1 of 1 skill(s) enabled for modeling')

    // Add a second skill
    await wrapper.find('.btn-add').trigger('click')
    expect(wrapper.text()).toContain('2 of 2 skill(s) enabled for modeling')

    // Attempt to save with empty content -> shows validation error instead of emitting
    await wrapper.find('.btn-primary').trigger('click')
    expect(wrapper.emitted('save')).toBeUndefined()
    expect(wrapper.find('.banner--err').text()).toContain('requires Markdown content')

    // Insert starter template into new skill and save
    await wrapper.find('.link-btn').trigger('click')
    await wrapper.find('.btn-primary').trigger('click')

    const emitted = wrapper.emitted('save')
    expect(emitted).toHaveLength(1)
    const saved = emitted![0][0] as WorkspaceSkill[]
    expect(saved).toHaveLength(2)
    expect(saved[0].name).toBe('Retail Lending Skill')
    expect(saved[1].content).toContain('# Domain Modeling Skill')
    expect(saved[1].enabled).toBe(true)
  })

  it('displays only enabled workspace skills in CopilotPanel and emits openSkills on click', async () => {
    const skills: WorkspaceSkill[] = [
      {
        id: 'sk_active',
        name: 'Active Domain Guide',
        description: 'Active skill',
        content: 'Follow domain rules',
        enabled: true,
        sourceFilename: null,
        updatedAt: '2026-12-23T00:00:00Z',
      },
      {
        id: 'sk_inactive',
        name: 'Disabled Legacy Guide',
        description: 'Disabled skill',
        content: 'Legacy rules',
        enabled: false,
        sourceFilename: null,
        updatedAt: '2026-12-23T00:00:00Z',
      },
    ]

    const wrapper = mount(CopilotPanel, {
      props: {
        loading: false,
        selectedTableCount: 3,
        skills,
        session: {
          workspaceId: 'ws_1',
          clusters: [],
          updatedAt: '2026-12-23T00:00:00Z',
          messages: [],
        },
      },
    })

    expect(wrapper.find('.skills-strip').text()).toContain('Active Domain Guide')
    expect(wrapper.find('.skills-strip').text()).not.toContain('Disabled Legacy Guide')

    await wrapper.find('.skills-strip__btn').trigger('click')
    expect(wrapper.emitted('openSkills')).toHaveLength(1)
  })
})
