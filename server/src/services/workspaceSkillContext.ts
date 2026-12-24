import type { WorkspaceSkill } from '@shared'
import type { DataAgentContextItem } from './dataAgentService.js'

export function getEnabledWorkspaceSkills(skills: WorkspaceSkill[]): WorkspaceSkill[] {
  return skills.filter((skill) => skill.enabled && skill.content.trim().length > 0)
}

/**
 * Formats enabled workspace skills as a structured prompt section for modeling turns.
 */
export function formatWorkspaceSkillsPromptSection(skills: WorkspaceSkill[]): string {
  const enabled = getEnabledWorkspaceSkills(skills)
  if (enabled.length === 0) return ''

  const blocks = enabled.map((skill, idx) => {
    const lines = [`### Skill ${idx + 1}: ${skill.name}`]
    if (skill.description.trim()) {
      lines.push(`Description: ${skill.description.trim()}`)
    }
    lines.push(skill.content.trim())
    return lines.join('\n')
  })

  return [
    'Workspace Modeling Skills (follow these domain conventions, naming rules, and modeling guidelines):',
    ...blocks,
  ].join('\n\n')
}

/**
 * Builds AG-UI `context` entries for DataAgent runs so skills are available both in
 * the structured context array and in the modeling prompt.
 */
export function buildWorkspaceSkillsContext(
  workspaceName: string,
  skills: WorkspaceSkill[],
): DataAgentContextItem[] {
  return getEnabledWorkspaceSkills(skills).map((skill) => ({
    description: `Workspace "${workspaceName}" Modeling Skill: ${skill.name}${skill.description.trim() ? ` — ${skill.description.trim()}` : ''}`,
    value: skill.content.trim(),
  }))
}
