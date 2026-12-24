// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { isMockStudioApi, studioApi } from '@/api/studioApi'
import { resetMockStudioState } from '@/api/mock/studioApiMock'
import type { CopilotStreamEvent } from '@shared'

describe('Mock Studio API (standalone demo mode without backend)', () => {
  beforeEach(() => {
    resetMockStudioState()
  })

  it('defaults to mock mode and reports healthy status', async () => {
    expect(isMockStudioApi).toBe(true)
    const health = await studioApi.getHealth()
    expect(health.status).toBe('ok')
    expect(health.database.connected).toBe(true)
  })

  it('supports OpenMetadata config, connection test, catalog tree, filtering, and PII-masked table details', async () => {
    const cfg = await studioApi.getOpenMetadataConfig()
    expect(cfg.configured).toBe(true)

    const testRes = await studioApi.testOpenMetadataConnection()
    expect(testRes.ok).toBe(true)
    expect(testRes.customProperties.length).toBeGreaterThan(0)

    const tree = await studioApi.getCatalogTree()
    expect(tree.domains.length).toBeGreaterThanOrEqual(2)
    expect(tree.services.length).toBeGreaterThanOrEqual(2)

    const amlTables = await studioApi.listCatalogTables({ domain: 'AML_Compliance' })
    expect(amlTables.total).toBe(19)

    const custDetail = await studioApi.getCatalogTableDetail(
      'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer',
    )
    expect(custDetail.piiMaskedColumnCount).toBe(2)
    const idCol = custDetail.columns.find((c) => c.name === 'id_number')
    expect(idCol?.isPiiSensitive).toBe(true)
    expect(idCol?.sampleValues).toEqual([])
  })

  it('supports DataAgent config save and connectivity test', async () => {
    const saved = await studioApi.saveDataAgentConfig({
      baseUrl: 'http://127.0.0.1:9999',
      authToken: 'secret-demo-token',
      timeoutMs: 120000,
    })
    expect(saved.baseUrl).toBe('http://127.0.0.1:9999')
    expect(saved.hasAuthToken).toBe(true)

    const test = await studioApi.testDataAgentConnection()
    expect(test.ok).toBe(true)
    expect(test.pluginInstalled).toBe(true)
  })

  it('supports workspace CRUD, skills persistence, schema drift checks, and cascade delete protection', async () => {
    const initial = await studioApi.listWorkspaces()
    expect(initial.map((w) => w.id)).toContain('ws_aml')
    expect(initial.map((w) => w.id)).toContain('ws_lending')

    const amlDrift = await studioApi.getWorkspaceDrift('ws_aml')
    expect(amlDrift.openMetadataConnected).toBe(true)
    expect(amlDrift.totalErrors).toBe(0)

    const created = await studioApi.createWorkspace({
      name: 'Demo Credit Risk',
      description: 'Standalone demo workspace',
      primaryDomainFqn: 'Finance.Lending',
    })
    expect(created.name).toBe('Demo Credit Risk')

    const withSkills = await studioApi.saveWorkspaceSkills(created.id, [
      {
        id: 'sk_demo',
        name: 'Credit Rules',
        description: 'Demo rules',
        content: '# Credit Rules\nUse snake_case.',
        enabled: true,
        sourceFilename: 'SKILL.md',
        updatedAt: new Date().toISOString(),
      },
    ])
    expect(withSkills.enabledSkillsCount).toBe(1)

    // Deleting an object referenced by links without cascade throws 409
    await expect(studioApi.deleteObjectType('ws_lending', 'obj_loan', false)).rejects.toThrow(
      /referenced by/,
    )

    // Deleting with cascade succeeds
    const afterCascade = await studioApi.deleteObjectType('ws_lending', 'obj_loan', true)
    expect(afterCascade.draft.objects.some((o) => o.id === 'obj_loan')).toBe(false)

    await studioApi.deleteWorkspace(created.id)
    const remaining = await studioApi.listWorkspaces()
    expect(remaining.some((w) => w.id === created.id)).toBe(false)
  })

  it('streams Copilot turns, produces editable proposals, and applies accepted items to Draft', async () => {
    const events: CopilotStreamEvent[] = []
    const res = await studioApi.streamCopilotTurn(
      'ws_lending',
      { triggerInitialDraft: true },
      (ev) => events.push(ev),
    )

    expect(res).not.toBeNull()
    expect(events.some((e) => e.type === 'run_started')).toBe(true)
    expect(events.some((e) => e.type === 'tool_result')).toBe(true)
    expect(events.some((e) => e.type === 'text_delta')).toBe(true)
    expect(events.some((e) => e.type === 'turn_completed')).toBe(true)
    expect(res?.proposal?.items.length).toBeGreaterThan(0)

    // Pre-publish validation should block while proposals are pending
    const blocked = await studioApi.validatePrePublish('ws_lending')
    expect(blocked.canPublish).toBe(false)
    expect(blocked.blockingErrors.some((e) => e.code === 'PENDING_PROPOSALS')).toBe(true)

    // Accept all proposals -> Loan Collateral should be added to Draft
    const resolved = await studioApi.resolveAllProposals('ws_lending', 'accept')
    expect(resolved.proposal).toBeNull()
    expect(resolved.workspace.draft.objects.some((o) => o.id === 'obj_collateral')).toBe(true)

    // Now publish v2 with sync and diff v1 -> v2
    const published = await studioApi.createVersion('ws_lending', {
      releaseNotes: 'Added Loan Collateral object and metric',
      operatorName: 'Demo Steward',
      confirmWarnings: true,
      syncToOpenMetadata: true,
    })
    expect(published.version.versionNumber).toBe(2)
    expect(published.version.syncStatus).toBe('SYNCED')

    const diff = await studioApi.diffVersions('ws_lending', 'v1', 'v2')
    expect(diff.summary.added).toBeGreaterThan(0)

    // Rollback back to v1
    const rolled = await studioApi.rollbackVersion('ws_lending', 'ver_ws_lending_v1')
    expect(rolled.versionNumber).toBe(1)
    expect(rolled.isActive).toBe(true)
  })

  it('runs 4-stage NL2SQL sandbox verification in both Draft and Published modes', async () => {
    const draftTrace = await studioApi.runSandboxQuery({
      workspaceId: 'ws_lending',
      mode: 'draft',
      question: 'Show total principal of delinquent loans grouped by customer',
    })
    expect(draftTrace.stage1Recalled.length).toBeGreaterThan(0)
    expect(draftTrace.stage3Sql).toContain('SELECT')
    expect(draftTrace.stage4Validation.valid).toBe(true)

    const pubTrace = await studioApi.runSandboxQuery({
      workspaceId: 'ws_aml',
      mode: 'published',
      question: 'Show total transaction volume USD for high-risk customers',
    })
    expect(pubTrace.retrievalSource).toContain('OpenMetadata Published Glossary')
    expect(pubTrace.stage4Validation.valid).toBe(true)

    const hist = await studioApi.listSandboxHistory('ws_lending')
    expect(hist.length).toBeGreaterThanOrEqual(1)

    const amlHist = await studioApi.listSandboxHistory('ws_aml')
    expect(amlHist.length).toBeGreaterThanOrEqual(1)
  })

  it('infers intra-batch FK links and M:N bridge table links when drafting a fresh workspace', async () => {
    const ws = await studioApi.createWorkspace({
      name: 'Fresh AML Graph',
      description: 'Test fresh workspace link synthesis',
      primaryDomainFqn: 'AML_Compliance',
    })

    await studioApi.updateWorkspace(ws.id, {
      selectedTables: [
        'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer',
        'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_account',
        'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_transaction',
        'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_aml_alert',
        'bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_alert_transaction',
        'bank_data_platform.enterprise_aml_dw.aml_ontology_links.link_beneficial_ownership',
      ],
    })

    const res = await studioApi.runCopilotTurn(ws.id, { triggerInitialDraft: true })
    const items = res.proposal?.items ?? []
    const objectItems = items.filter((i) => i.entityType === 'object')
    const linkItems = items.filter((i) => i.entityType === 'link')

    expect(objectItems.length).toBe(4)
    expect(linkItems.length).toBeGreaterThanOrEqual(4)
    // Includes both direct FK links and M:N bridge_table links
    expect(
      linkItems.some((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'foreign_key'),
    ).toBe(true)
    expect(
      linkItems.some((i) => (i.after?.binding as { mode?: string } | undefined)?.mode === 'bridge_table'),
    ).toBe(true)

    const accepted = await studioApi.resolveAllProposals(ws.id, 'accept')
    expect(accepted.workspace.draft.objects.length).toBe(4)
    expect(accepted.workspace.draft.links.length).toBeGreaterThanOrEqual(4)

    const validation = await studioApi.validatePrePublish(ws.id)
    expect(validation.blockingErrors).toEqual([])
    expect(validation.canPublish).toBe(true)
  })

  it('discovers schema-verified Links on demand via Copilot Link Discovery', async () => {
    const linkRes = await studioApi.runCopilotTurn('ws_aml', {
      message: 'Scan OpenMetadata foreign keys and bridge tables to discover and add missing Link relationships',
    })
    const discoveredLinks = (linkRes.proposal?.items ?? []).filter((i) => i.entityType === 'link')
    expect(discoveredLinks.length).toBeGreaterThanOrEqual(1)

    await studioApi.resolveAllProposals('ws_aml', 'accept')
    const amlDrift = await studioApi.getWorkspaceDrift('ws_aml')
    expect(amlDrift.totalErrors).toBe(0)
  })

  it('supports Model Audit multi-select card producing Links and Metrics together', async () => {
    const auditRes = await studioApi.runCopilotTurn('ws_lending', {
      message: 'Run a coverage audit on the current ontology to check for missing Links, metrics, and business filters',
    })
    const auditMsg = auditRes.session.messages[auditRes.session.messages.length - 1]
    expect(auditMsg.questions.length).toBe(1)
    const auditQ = auditMsg.questions[0]
    expect(auditQ.multiSelect).toBe(true)

    const auditApply = await studioApi.runCopilotTurn('ws_lending', {
      answers: [
        {
          questionId: auditQ.id,
          selectedOptionIds: ['opt_discover_links', 'opt_add_kpi'],
          customText: '',
        },
      ],
    })
    const auditItems = auditApply.proposal?.items ?? []
    expect(auditItems.some((i) => i.entityType === 'link')).toBe(true)
    expect(auditItems.some((i) => i.entityType === 'metric')).toBe(true)

    await studioApi.resolveAllProposals('ws_lending', 'accept')
    const drift = await studioApi.getWorkspaceDrift('ws_lending')
    expect(drift.totalErrors).toBe(0)
  })

  it('supports Entity Split disambiguation producing a Sub-Entity and inherited Link', async () => {
    const splitAsk = await studioApi.runCopilotTurn('ws_lending', {
      message: 'How should we split Corporate Loan and Retail Loan sub-entities?',
    })
    const splitQ = splitAsk.session.messages[splitAsk.session.messages.length - 1].questions[0]
    expect(splitQ).toBeDefined()

    const splitApply = await studioApi.runCopilotTurn('ws_lending', {
      answers: [
        {
          questionId: splitQ.id,
          selectedOptionIds: ['opt_subentity'],
          customText: '',
        },
      ],
    })
    const splitItems = splitApply.proposal?.items ?? []
    expect(splitItems.some((i) => i.entityType === 'object')).toBe(true)
    expect(splitItems.some((i) => i.entityType === 'link')).toBe(true)

    await studioApi.resolveAllProposals('ws_lending', 'accept')
    const lendingValidation = await studioApi.validatePrePublish('ws_lending')
    expect(lendingValidation.blockingErrors).toEqual([])
  })

  it('connects to Enterprise Knowledge Base (EKB) via @EKB, streams ekb_search, and emits schema-verified proposals with zero drift', async () => {
    const events: CopilotStreamEvent[] = []
    const res = await studioApi.streamCopilotTurn(
      'ws_aml',
      {
        message: 'Search structuring and EDD policies and model filters and metrics',
        sources: ['ekb'],
      },
      (ev) => events.push(ev),
    )

    expect(res).not.toBeNull()
    expect(events.some((e) => e.type === 'tool_start' && e.name === 'ekb_search')).toBe(true)
    expect(events.some((e) => e.type === 'tool_result' && e.name === 'ekb_search')).toBe(true)

    const userMsg = res!.session.messages[res!.session.messages.length - 2]
    const assistantMsg = res!.session.messages[res!.session.messages.length - 1]
    expect(userMsg.sources).toEqual(['ekb'])
    expect(assistantMsg.content).toContain('Enterprise Knowledge Base (EKB)')
    expect(assistantMsg.content).toContain('EKB-AML-2026-04')
    expect(assistantMsg.toolEvents.some((ev) => ev.name === 'ekb_search')).toBe(true)
    expect((res!.proposal?.items ?? []).length).toBeGreaterThanOrEqual(2)

    await studioApi.resolveAllProposals('ws_aml', 'accept')
    const amlDrift = await studioApi.getWorkspaceDrift('ws_aml')
    expect(amlDrift.totalErrors).toBe(0)
  })
})
