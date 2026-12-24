import crypto from 'node:crypto'
import {
  createEmptyDraft,
  ontologyDraftSchema,
  workspaceSkillSchema,
  type CreateWorkspaceInput,
  type OntologyDraft,
  type OntologyWorkspaceDetail,
  type OntologyWorkspaceSummary,
  type UpdateWorkspaceInput,
  type WorkspaceSkill,
} from '@shared'
import type { DatabaseAdapter } from '../db/adapter.js'

interface WorkspaceRow extends Record<string, unknown> {
  id: string
  name: string
  description: string
  primary_domain_fqn: string | null
  selected_tables_json: string
  skills_json?: string | null
  draft_json: string
  pending_proposal_json: string | null
  active_version_id: string | null
  created_at: string
  updated_at: string
  active_version_number?: number | null
}

function httpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

export function assertDraftReferentialIntegrity(draft: OntologyDraft): void {
  const objectIds = new Set<string>()
  for (const obj of draft.objects) {
    if (objectIds.has(obj.id)) {
      throw httpError(`Duplicate Object Type ID "${obj.id}".`, 400)
    }
    objectIds.add(obj.id)
  }

  for (const link of draft.links) {
    if (!objectIds.has(link.sourceObjectId)) {
      throw httpError(
        `Link "${link.displayName}" references missing source Object Type "${link.sourceObjectId}".`,
        400,
      )
    }
    if (!objectIds.has(link.targetObjectId)) {
      throw httpError(
        `Link "${link.displayName}" references missing target Object Type "${link.targetObjectId}".`,
        400,
      )
    }
  }

  for (const filter of draft.businessFilters) {
    if (!objectIds.has(filter.objectTypeId)) {
      throw httpError(
        `Business Filter "${filter.displayName}" references missing Object Type "${filter.objectTypeId}".`,
        400,
      )
    }
  }

  for (const metric of draft.metrics) {
    if (metric.objectTypeId && !objectIds.has(metric.objectTypeId)) {
      throw httpError(
        `Metric "${metric.displayName}" references missing Object Type "${metric.objectTypeId}".`,
        400,
      )
    }
  }
}

function countPendingProposals(rawJson: string | null): number {
  if (!rawJson) return 0
  try {
    const parsed = JSON.parse(rawJson) as { items?: Array<{ status?: string }> }
    if (!Array.isArray(parsed?.items)) return 0
    return parsed.items.filter((item) => item.status === 'pending').length
  } catch {
    return 0
  }
}

function parseWorkspaceSkills(rawJson: string | null | undefined): WorkspaceSkill[] {
  if (!rawJson) return []
  try {
    const parsed = JSON.parse(rawJson)
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => workspaceSkillSchema.parse(item))
  } catch {
    return []
  }
}

function normalizeWorkspaceSkills(rawSkills: WorkspaceSkill[], now: string): WorkspaceSkill[] {
  const seenIds = new Set<string>()
  return rawSkills.map((raw) => {
    const parsed = workspaceSkillSchema.parse(raw)
    if (seenIds.has(parsed.id)) {
      throw httpError(`Duplicate Skill ID "${parsed.id}".`, 400)
    }
    seenIds.add(parsed.id)
    return {
      ...parsed,
      name: parsed.name.trim(),
      description: parsed.description.trim(),
      content: parsed.content.trim(),
      sourceFilename: parsed.sourceFilename?.trim() || null,
      updatedAt: parsed.updatedAt || now,
    }
  })
}

export class OntologyWorkspaceService {
  constructor(private readonly db: DatabaseAdapter) {}

  private mapRowToDetail(row: WorkspaceRow): OntologyWorkspaceDetail {
    const selectedTables = JSON.parse(row.selected_tables_json || '[]') as string[]
    const skills = parseWorkspaceSkills(row.skills_json)
    const draft = ontologyDraftSchema.parse(JSON.parse(row.draft_json))
    const pendingProposalCount = countPendingProposals(row.pending_proposal_json)

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      primaryDomainFqn: row.primary_domain_fqn,
      selectedTables,
      selectedTablesCount: selectedTables.length,
      skills,
      skillsCount: skills.length,
      enabledSkillsCount: skills.filter((s) => s.enabled).length,
      objectCount: draft.objects.length,
      linkCount: draft.links.length,
      metricCount: draft.metrics.length,
      filterCount: draft.businessFilters.length,
      activeVersionId: row.active_version_id,
      activeVersionNumber:
        row.active_version_number !== undefined && row.active_version_number !== null
          ? Number(row.active_version_number)
          : null,
      pendingProposalCount,
      draft,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  private mapRowToSummary(row: WorkspaceRow): OntologyWorkspaceSummary {
    const detail = this.mapRowToDetail(row)
    return {
      id: detail.id,
      name: detail.name,
      description: detail.description,
      primaryDomainFqn: detail.primaryDomainFqn,
      selectedTablesCount: detail.selectedTablesCount,
      skillsCount: detail.skillsCount,
      enabledSkillsCount: detail.enabledSkillsCount,
      objectCount: detail.objectCount,
      linkCount: detail.linkCount,
      metricCount: detail.metricCount,
      filterCount: detail.filterCount,
      activeVersionId: detail.activeVersionId,
      activeVersionNumber: detail.activeVersionNumber,
      pendingProposalCount: detail.pendingProposalCount,
      createdAt: detail.createdAt,
      updatedAt: detail.updatedAt,
    }
  }

  private async fetchWorkspaceRow(workspaceId: string): Promise<WorkspaceRow | null> {
    return this.db.queryOne<WorkspaceRow>(
      `SELECT w.*, v.version_number AS active_version_number
       FROM ontology_workspaces w
       LEFT JOIN ontology_versions v ON v.id = w.active_version_id
       WHERE w.id = $1`,
      [workspaceId],
    )
  }

  async listWorkspaces(): Promise<OntologyWorkspaceSummary[]> {
    const rows = await this.db.query<WorkspaceRow>(
      `SELECT w.*, v.version_number AS active_version_number
       FROM ontology_workspaces w
       LEFT JOIN ontology_versions v ON v.id = w.active_version_id
       ORDER BY w.updated_at DESC, w.created_at DESC`,
    )
    return rows.map((row) => this.mapRowToSummary(row))
  }

  async getWorkspace(workspaceId: string): Promise<OntologyWorkspaceDetail> {
    const row = await this.fetchWorkspaceRow(workspaceId)
    if (!row) {
      throw httpError(`Ontology workspace "${workspaceId}" was not found.`, 404)
    }
    return this.mapRowToDetail(row)
  }

  async createWorkspace(input: CreateWorkspaceInput): Promise<OntologyWorkspaceDetail> {
    const id = `ws_${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    const draft = createEmptyDraft()

    await this.db.execute(
      `INSERT INTO ontology_workspaces (
        id, name, description, primary_domain_fqn, selected_tables_json, skills_json, draft_json,
        pending_proposal_json, active_version_id, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id,
        input.name.trim(),
        input.description ?? '',
        input.primaryDomainFqn ?? null,
        JSON.stringify([]),
        JSON.stringify([]),
        JSON.stringify(draft),
        null,
        null,
        now,
        now,
      ],
    )
    return this.getWorkspace(id)
  }

  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<OntologyWorkspaceDetail> {
    const existing = await this.getWorkspace(workspaceId)
    const now = new Date().toISOString()
    const nextName = input.name !== undefined ? input.name.trim() : existing.name
    const nextDescription =
      input.description !== undefined ? input.description : existing.description
    const nextDomain =
      input.primaryDomainFqn !== undefined ? input.primaryDomainFqn : existing.primaryDomainFqn
    const nextSelectedTables =
      input.selectedTables !== undefined
        ? Array.from(new Set(input.selectedTables.map((t) => t.trim()).filter(Boolean)))
        : existing.selectedTables
    const nextSkills =
      input.skills !== undefined ? normalizeWorkspaceSkills(input.skills, now) : existing.skills

    await this.db.execute(
      `UPDATE ontology_workspaces
       SET name = $1, description = $2, primary_domain_fqn = $3, selected_tables_json = $4, skills_json = $5, updated_at = $6
       WHERE id = $7`,
      [
        nextName,
        nextDescription,
        nextDomain,
        JSON.stringify(nextSelectedTables),
        JSON.stringify(nextSkills),
        now,
        workspaceId,
      ],
    )
    return this.getWorkspace(workspaceId)
  }

  async saveSkills(
    workspaceId: string,
    rawSkills: WorkspaceSkill[],
  ): Promise<OntologyWorkspaceDetail> {
    await this.getWorkspace(workspaceId)
    const now = new Date().toISOString()
    const normalized = normalizeWorkspaceSkills(rawSkills, now)
    await this.db.execute(
      'UPDATE ontology_workspaces SET skills_json = $1, updated_at = $2 WHERE id = $3',
      [JSON.stringify(normalized), now, workspaceId],
    )
    return this.getWorkspace(workspaceId)
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const existing = await this.fetchWorkspaceRow(workspaceId)
    if (!existing) {
      throw httpError(`Ontology workspace "${workspaceId}" was not found.`, 404)
    }
    await this.db.execute('DELETE FROM ontology_workspaces WHERE id = $1', [workspaceId])
  }

  async saveDraft(workspaceId: string, rawDraft: OntologyDraft): Promise<OntologyWorkspaceDetail> {
    await this.getWorkspace(workspaceId)
    const draft = ontologyDraftSchema.parse(rawDraft)
    assertDraftReferentialIntegrity(draft)

    const now = new Date().toISOString()
    await this.db.execute(
      'UPDATE ontology_workspaces SET draft_json = $1, updated_at = $2 WHERE id = $3',
      [JSON.stringify(draft), now, workspaceId],
    )
    return this.getWorkspace(workspaceId)
  }

  async deleteObjectType(
    workspaceId: string,
    objectId: string,
    options: { cascade?: boolean } = {},
  ): Promise<OntologyWorkspaceDetail> {
    const workspace = await this.getWorkspace(workspaceId)
    const targetObj = workspace.draft.objects.find((o) => o.id === objectId)
    if (!targetObj) {
      throw httpError(`Object Type "${objectId}" was not found in workspace "${workspaceId}".`, 404)
    }

    const referencingLinks = workspace.draft.links.filter(
      (l) => l.sourceObjectId === objectId || l.targetObjectId === objectId,
    )
    const referencingFilters = workspace.draft.businessFilters.filter(
      (f) => f.objectTypeId === objectId,
    )

    if ((referencingLinks.length > 0 || referencingFilters.length > 0) && !options.cascade) {
      const parts: string[] = []
      if (referencingLinks.length > 0) {
        parts.push(`Links: ${referencingLinks.map((l) => l.displayName).join(', ')}`)
      }
      if (referencingFilters.length > 0) {
        parts.push(`Business Filters: ${referencingFilters.map((f) => f.displayName).join(', ')}`)
      }
      throw httpError(
        `Cannot delete Object Type "${targetObj.displayName}" because it is referenced by ${parts.join(' and ')}. Pass cascade=true to remove dependent items.`,
        409,
      )
    }

    const nextDraft: OntologyDraft = {
      objects: workspace.draft.objects.filter((o) => o.id !== objectId),
      links: workspace.draft.links.filter(
        (l) => l.sourceObjectId !== objectId && l.targetObjectId !== objectId,
      ),
      businessFilters: workspace.draft.businessFilters.filter((f) => f.objectTypeId !== objectId),
      metrics: workspace.draft.metrics.map((m) =>
        m.objectTypeId === objectId ? { ...m, objectTypeId: null } : m,
      ),
    }

    return this.saveDraft(workspaceId, nextDraft)
  }
}
