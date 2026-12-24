import {
  sandboxTraceSchema,
  type CatalogTableDetail,
  type OntologyDraft,
  type OntologyWorkspaceDetail,
  type RecalledElement,
  type ResolvedBindingSummary,
  type SandboxClarification,
  type SandboxDryRun,
  type SandboxGuardrailRule,
  type SandboxLoopIteration,
  type SandboxProcessLogEntry,
  type SandboxQueryAnalysis,
  type SandboxQueryInput,
  type SandboxSecurityGuardrail,
  type SandboxStreamEvent,
  type SandboxTrace,
  type SandboxWorkflowStage,
  type SandboxWorkflowTrace,
  type SqlValidationDiagnostic,
  type SqlValidationResult,
} from '@shared'
import { createInitialSandboxSessions } from './sandboxFixtures'

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fa5_]+/)
    .filter((t) => t.length >= 2)
}

function keywordScore(tokens: string[], haystack: string): number {
  if (tokens.length === 0) return 0.25
  const lower = haystack.toLowerCase()
  let hits = 0
  for (const tok of tokens) {
    if (lower.includes(tok)) hits += 1
  }
  return Math.round((hits / tokens.length) * 100) / 100
}

function sqlTableShort(fqn: string): string {
  const parts = fqn.split('.')
  return parts.length >= 2 ? `${parts[parts.length - 2]}.${parts[parts.length - 1]}` : fqn
}

function hasBalancedParens(sql: string): boolean {
  let depth = 0
  let inSingle = false
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i]
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle
      continue
    }
    if (inSingle) continue
    if (ch === '(') depth += 1
    if (ch === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0 && !inSingle
}

const seedTracesIndex: SandboxTrace[] = Object.values(createInitialSandboxSessions())
  .flat()
  .flatMap((s) => s.traces)

function findMatchingSeedTemplate(workspaceId: string, question: string): SandboxTrace | null {
  const norm = question.trim().toLowerCase()
  const exact = seedTracesIndex.find(
    (t) => t.workspaceId === workspaceId && t.question.trim().toLowerCase() === norm,
  )
  if (exact) return JSON.parse(JSON.stringify(exact)) as SandboxTrace
  return null
}

function buildRealisticPreviewRows(
  workspaceId: string,
  sql: string,
  selectColumns: string[],
  maskedCols: string[],
): { columns: string[]; rows: Array<Record<string, unknown>> } {
  const cleanCols = selectColumns
    .map((c) => {
      const asMatch = c.match(/\bAS\s+([a-zA-Z_][a-zA-Z0-9_]*)$/i)
      if (asMatch) return asMatch[1]
      const dotParts = c.split('.')
      return dotParts[dotParts.length - 1].replace(/[^a-zA-Z0-9_]/g, '')
    })
    .filter((c) => c && c !== '*')

  const columns = cleanCols.length > 0 ? Array.from(new Set(cleanCols)) : ['entity_id', 'metric_value', 'record_count']
  const isAml = workspaceId === 'ws_aml' || /aml|alert|txn|watchlist|sar|str/i.test(sql)

  const sampleNames = ['Alice Mercer', 'Bob Wang', 'Claire Vance', 'David Lin', 'Elena Rostova']
  const sampleSegments = ['SME', 'RETAIL', 'PRIVATE', 'SME', 'RETAIL']
  const sampleCountries = ['US', 'SG', 'AE', 'KY', 'GB']
  const sampleStatuses = isAml
    ? ['HIGH', 'HIGH', 'MEDIUM', 'HIGH', 'LOW']
    : ['DELINQUENT', 'ACTIVE', 'DELINQUENT', 'ACTIVE', 'ACTIVE']
  const sampleChannels = ['WIRE_SWIFT', 'WIRE_SWIFT', 'ACH', 'CASH', 'INTERNAL']

  const rows: Array<Record<string, unknown>> = []
  for (let i = 0; i < 5; i += 1) {
    const row: Record<string, unknown> = {}
    for (const col of columns) {
      const lower = col.toLowerCase()
      if (maskedCols.some((mc) => mc.toLowerCase().endsWith(lower))) {
        row[col] = `***-**-${4100 + i * 173}`
      } else if (lower.includes('customer_id')) {
        row[col] = isAml ? `CIF-100${12 + i * 7}` : `CUST-40${15 + i * 11}`
      } else if (lower.includes('loan_id')) {
        row[col] = `LN-880${10 + i * 13}`
      } else if (lower.includes('account_id')) {
        row[col] = `ACC-20${41 + i * 9}`
      } else if (lower.includes('device_id')) {
        row[col] = `DEV-${8840 + i * 37}`
      } else if (lower.includes('alert_id')) {
        row[col] = `ALT-${5102 + i * 19}`
      } else if (lower.includes('case_id')) {
        row[col] = `CASE-${301 + i * 4}`
      } else if (lower.includes('name')) {
        row[col] = sampleNames[i]
      } else if (lower.includes('segment')) {
        row[col] = sampleSegments[i]
      } else if (lower.includes('country') || lower.includes('nationality')) {
        row[col] = sampleCountries[i]
      } else if (lower.includes('channel')) {
        row[col] = sampleChannels[i]
      } else if (lower.includes('is_pep') || lower.includes('is_vpn') || lower.includes('is_high_risk')) {
        row[col] = i % 2 === 0
      } else if (lower.includes('status') || lower.includes('rating')) {
        row[col] = sampleStatuses[i]
      } else if (lower.includes('overdue') || lower.includes('days')) {
        row[col] = 68 - i * 9
      } else if (lower.includes('count') || lower.includes('cnt')) {
        row[col] = 14 - i * 2
      } else if (lower.includes('score') || lower.includes('pct') || lower.includes('rate')) {
        row[col] = Number((94.2 - i * 5.8).toFixed(1))
      } else if (
        lower.includes('amount') ||
        lower.includes('principal') ||
        lower.includes('volume') ||
        lower.includes('usd') ||
        lower.includes('balance') ||
        lower.includes('paid')
      ) {
        row[col] = (5 - i) * 74500 + i * 12400
      } else if (lower.includes('id')) {
        row[col] = `ID-${9001 + i * 17}`
      } else {
        row[col] = `VAL-${i + 1}`
      }
    }
    rows.push(row)
  }
  return { columns, rows }
}

export interface BuildMockTraceOptions {
  ws: OntologyWorkspaceDetail
  activeModel: OntologyDraft
  retrievalSource: string
  input: SandboxQueryInput
  catalogTableByFqn: Map<string, CatalogTableDetail>
  previousTracesInSession: SandboxTrace[]
  nextId: (prefix: string) => string
}

function isAmbiguousQuestion(question: string): boolean {
  const normalized = question.trim().toLowerCase()
  return (
    /^(show|list|get|check|find|analyze|give)\s+(me\s+)?(the\s+)?(risky|suspicious|bad|flagged)\s+(transactions?|loans?|activity|customers?|alerts?|records?)(\s+and\s+customer\s+exposure)?[.?!]*$/i.test(
      normalized,
    ) ||
    /^(show|give)\s+(me\s+)?(the\s+)?(report|summary|numbers|metrics|data)[.?!]*$/i.test(normalized)
  )
}

function isOutOfScopeDomainQuestion(question: string): boolean {
  return /\b(crypto|cryptocurrency|bitcoin|nft|payroll|employee bonus|weather|inventory|shipment|sku|marketing campaign)\b/i.test(
    question,
  )
}

function buildClarificationForWorkspace(
  ws: OntologyWorkspaceDetail,
  activeModel: OntologyDraft,
  question: string,
): SandboxClarification {
  if (ws.id === 'ws_aml') {
    return {
      reason: `Your request "${question}" is too broad across multiple AML risk definitions in this ontology. Please clarify which criteria to apply before I generate and dry-run SQL:`,
      questions: [
        'Which risk definition should be used — high-risk customers with open AML alerts, SWIFT wire transfers over $10,000 to FATF high-risk jurisdictions, or shared-device mule rings?',
        'How should the output be grouped (by customer, by counterparty country, or by shared device)?',
      ],
      suggestedReplies: [
        'Show total suspicious transaction volume USD and alert count for high-risk customers',
        'Narrow down to SWIFT wire transfers over $10,000 into FATF high-risk jurisdictions',
        'Find shared devices used by 3 or more customers linked to open AML alerts and total wire volume',
      ],
    }
  }
  if (ws.id === 'ws_lending') {
    return {
      reason: `Your request "${question}" does not specify the delinquency rule or borrower segment. Please provide a quick follow-up so I can compile an accurate query:`,
      questions: [
        'Which delinquency definition should be applied — delinquent loans (overdue_days > 30) or overdue installments on active SME loans?',
        'Do you want total principal grouped by customer, or scheduled vs. paid collection amounts?',
      ],
      suggestedReplies: [
        'Show total principal of delinquent loans grouped by customer',
        'Compare scheduled vs paid amounts for overdue installments on active SME loans',
        'List all active loans with borrower full name, segment, and principal amount over $50,000',
      ],
    }
  }
  const objNames = activeModel.objects.slice(0, 4).map((o) => o.displayName)
  return {
    reason: `Your request "${question}" needs more specificity before SQL generation. Please clarify the target entity, metric, and filter scope:`,
    questions: [
      `Which entity should be the primary focus (${objNames.join(', ') || 'workspace entities'})?`,
      'What time range, threshold, or status filter should be applied?',
    ],
    suggestedReplies: [
      'Show total principal of delinquent loans grouped by customer',
      'Compare overdue installments and active balance grouped by customer segment with retry check',
    ],
  }
}

export function buildRichMockSandboxTrace(opts: BuildMockTraceOptions): SandboxTrace {
  const { ws, activeModel, retrievalSource, input, catalogTableByFqn, previousTracesInSession, nextId } = opts
  const sourceTag: 'studio_draft' | 'openmetadata_api' =
    input.mode === 'published' ? 'openmetadata_api' : 'studio_draft'
  const qLower = input.question.toLowerCase()
  const prevTrace =
    previousTracesInSession.length > 0
      ? previousTracesInSession[previousTracesInSession.length - 1]
      : null
  const resolvingPriorClarification = Boolean(prevTrace?.workflow?.clarification)

  // 0a. Ambiguous / under-specified question -> pause and ask user to follow up with more information
  if (!input.overrideSqlForValidation && isAmbiguousQuestion(input.question)) {
    const clarification = buildClarificationForWorkspace(ws, activeModel, input.question)
    const candidateObjects = activeModel.objects.slice(0, 3)
    const recalledElements: RecalledElement[] = [
      ...candidateObjects.map((o, idx) => ({
        kind: 'object' as const,
        name: o.displayName,
        apiName: o.apiName,
        score: Number((0.76 - idx * 0.05).toFixed(2)),
        source: sourceTag,
        summary: o.binding?.primaryTableFqn || o.description,
      })),
      ...activeModel.businessFilters.slice(0, 2).map((f) => ({
        kind: 'businessFilter' as const,
        name: f.displayName,
        apiName: f.apiName,
        score: 0.72,
        source: sourceTag,
        summary: f.whereSql,
      })),
    ]

    return sandboxTraceSchema.parse({
      id: nextId('sbx'),
      workspaceId: ws.id,
      sessionId: input.sessionId,
      mode: input.mode,
      question: input.question,
      retrievalSource,
      stage1Recalled: recalledElements,
      stage2Bindings: {
        tables: [],
        joinPaths: [],
        wherePredicates: [],
        metricExpressions: [],
      },
      stage3Sql: '',
      stage3Generator: 'dataagent_nl2sql',
      stage4Validation: {
        valid: true,
        astParsed: false,
        referencedTables: [],
        referencedColumns: [],
        piiSafeSamplesChecked: [],
        diagnostics: [],
      },
      agentTrace: {
        threadId: `sandbox-${ws.id}`,
        runId: nextId('run'),
        toolCalls: [
          { id: nextId('tc'), kind: 'tool', name: 'parse_query_intent', status: 'completed', summary: 'Detected ambiguous risk scope and missing filter parameters' },
          { id: nextId('tc'), kind: 'tool', name: 'semantic_fetch_ontology', status: 'completed', summary: `Matched ${recalledElements.length} candidate ontology definitions requiring disambiguation` },
        ],
        assistantSummary: clarification.reason,
        durationMs: 310,
      },
      workflow: {
        stages: [
          { id: 'queries', label: 'Queries', status: 'warning', durationMs: 95, summary: 'Ambiguous scope — follow-up needed', attempt: 1 },
          { id: 'semantic_fetch', label: 'Semantic Fetch', status: 'completed', durationMs: 215, summary: `${recalledElements.length} candidate definitions found`, attempt: 1 },
          { id: 'loop', label: 'Loop', status: 'skipped', durationMs: 0, summary: 'Paused pending user clarification', attempt: 1 },
          { id: 'generate_sql', label: 'Generate SQL', status: 'skipped', durationMs: 0, summary: 'Awaiting follow-up scope', attempt: 1 },
          { id: 'security_guardrail', label: 'Security Guardrail', status: 'skipped', durationMs: 0, summary: 'Skipped until SQL is generated', attempt: 1 },
          { id: 'sql_validation', label: 'SQL Validation', status: 'skipped', durationMs: 0, summary: 'Skipped until SQL is generated', attempt: 1 },
          { id: 'dry_run', label: 'Dry Run', status: 'skipped', durationMs: 0, summary: 'Awaiting user follow-up', attempt: 1 },
        ],
        queryAnalysis: {
          normalizedQuery: input.question,
          intent: 'clarification_needed',
          extractedEntities: candidateObjects.map((o) => o.displayName),
          extractedMetrics: [],
          extractedFilters: [],
          timeScope: null,
          followUpContext: null,
          complexity: 'low',
        },
        loopIterations: [],
        maxIterations: 3,
        sqlDialect: 'PostgreSQL',
        securityGuardrail: {
          verdict: 'passed',
          riskScore: 0,
          policyProfile:
            ws.id === 'ws_aml'
              ? 'AML Compliance Read-Only & PII Guard v2.4'
              : 'Enterprise Read-Only & PII Guard v2.1',
          blockedReason: null,
          rewrittenSql: null,
          rules: [],
        },
        dryRun: {
          status: 'skipped_clarification',
          engine: 'PostgreSQL 16 (Read-Only Sandbox)',
          executionTimeMs: 0,
          estimatedCost: 0,
          scannedRows: 0,
          rowLimit: 100,
          returnedRows: 0,
          explainSteps: [],
          maskedColumns: [],
          columns: [],
          previewRows: [],
          note: 'Execution paused until the user clarifies the requested scope.',
        },
        processLogs: [
          { id: nextId('log'), stage: 'queries', iteration: 1, offsetMs: 0, status: 'warning', title: 'Detected under-specified request', detail: 'Multiple risk definitions and time windows could match this question.' },
          { id: nextId('log'), stage: 'semantic_fetch', iteration: 1, offsetMs: 95, status: 'info', title: `Found ${recalledElements.length} candidate ontology elements`, detail: 'Paused before SQL synthesis to request user clarification.' },
          { id: nextId('log'), stage: 'dry_run', iteration: 1, offsetMs: 310, status: 'info', title: 'Awaiting user follow-up', detail: 'Presented clarifying questions and quick follow-up options.' },
        ],
        totalDurationMs: 310,
        clarification,
        errorMessage: null,
      },
      createdAt: new Date().toISOString(),
    })
  }

  // 0b. Clearly out-of-scope domain question -> return explicit schema/entity error
  if (!input.overrideSqlForValidation && isOutOfScopeDomainQuestion(input.question)) {
    const availableObjects = activeModel.objects.map((o) => o.displayName).join(', ')
    const errMsg = `No matching entities or metrics were found in the "${ws.name}" ontology for "${input.question}". Available entities in this workspace are: ${availableObjects || 'none yet'}. Please rephrase your question using these domain concepts or add the required tables to the workspace catalog scope.`

    return sandboxTraceSchema.parse({
      id: nextId('sbx'),
      workspaceId: ws.id,
      sessionId: input.sessionId,
      mode: input.mode,
      question: input.question,
      retrievalSource,
      stage1Recalled: [],
      stage2Bindings: {
        tables: [],
        joinPaths: [],
        wherePredicates: [],
        metricExpressions: [],
      },
      stage3Sql: '',
      stage3Generator: 'dataagent_nl2sql',
      stage4Validation: {
        valid: false,
        astParsed: false,
        referencedTables: [],
        referencedColumns: [],
        piiSafeSamplesChecked: [],
        diagnostics: [
          {
            severity: 'error',
            code: 'UNKNOWN_TABLE',
            message: `Requested concepts could not be mapped to any bound physical table in workspace "${ws.name}".`,
            suggestion: `Ask about ${availableObjects || 'bound workspace objects'}, or add the missing tables in OpenMetadata Catalog Scope.`,
          },
        ],
      },
      agentTrace: {
        threadId: `sandbox-${ws.id}`,
        runId: nextId('run'),
        toolCalls: [
          { id: nextId('tc'), kind: 'tool', name: 'semantic_fetch_ontology', status: 'error', summary: '0 ontology objects matched the requested domain concepts' },
        ],
        assistantSummary: errMsg,
        durationMs: 280,
      },
      workflow: {
        stages: [
          { id: 'queries', label: 'Queries', status: 'completed', durationMs: 80, summary: 'Parsed question entities', attempt: 1 },
          { id: 'semantic_fetch', label: 'Semantic Fetch', status: 'failed', durationMs: 200, summary: '0 matching ontology entities', attempt: 1 },
          { id: 'loop', label: 'Loop', status: 'skipped', durationMs: 0, summary: 'Halted — unmapped schema', attempt: 1 },
          { id: 'generate_sql', label: 'Generate SQL', status: 'skipped', durationMs: 0, summary: 'No bound tables available', attempt: 1 },
          { id: 'security_guardrail', label: 'Security Guardrail', status: 'skipped', durationMs: 0, summary: 'Skipped', attempt: 1 },
          { id: 'sql_validation', label: 'SQL Validation', status: 'failed', durationMs: 0, summary: 'UNKNOWN_TABLE diagnostic', attempt: 1 },
          { id: 'dry_run', label: 'Dry Run', status: 'skipped', durationMs: 0, summary: 'Skipped — schema error', attempt: 1 },
        ],
        queryAnalysis: {
          normalizedQuery: input.question,
          intent: 'entity_lookup',
          extractedEntities: [],
          extractedMetrics: [],
          extractedFilters: [],
          timeScope: null,
          followUpContext: null,
          complexity: 'low',
        },
        loopIterations: [],
        maxIterations: 3,
        sqlDialect: 'PostgreSQL',
        securityGuardrail: {
          verdict: 'passed',
          riskScore: 0,
          policyProfile:
            ws.id === 'ws_aml'
              ? 'AML Compliance Read-Only & PII Guard v2.4'
              : 'Enterprise Read-Only & PII Guard v2.1',
          blockedReason: null,
          rewrittenSql: null,
          rules: [],
        },
        dryRun: {
          status: 'skipped_validation',
          engine: 'PostgreSQL 16 (Read-Only Sandbox)',
          executionTimeMs: 0,
          estimatedCost: 0,
          scannedRows: 0,
          rowLimit: 100,
          returnedRows: 0,
          explainSteps: [],
          maskedColumns: [],
          columns: [],
          previewRows: [],
          note: 'Dry Run skipped because the requested concepts do not exist in the active ontology.',
        },
        processLogs: [
          { id: nextId('log'), stage: 'queries', iteration: 1, offsetMs: 0, status: 'info', title: 'Parsed natural-language query', detail: input.question },
          { id: nextId('log'), stage: 'semantic_fetch', iteration: 1, offsetMs: 80, status: 'blocked', title: 'No matching ontology entities found', detail: errMsg },
        ],
        totalDurationMs: 280,
        clarification: null,
        errorMessage: errMsg,
      },
      createdAt: new Date().toISOString(),
    })
  }

  // 1. Check if this matches one of our rich handcrafted demo presets (and no overrideSqlForValidation)
  if (!input.overrideSqlForValidation) {
    const seedMatch = findMatchingSeedTemplate(ws.id, input.question)
    if (seedMatch) {
      if (previousTracesInSession.length > 0 && seedMatch.workflow) {
        if (resolvingPriorClarification && prevTrace) {
          seedMatch.workflow.queryAnalysis.followUpContext = `Resolved clarification from Turn ${previousTracesInSession.length} ("${prevTrace.question.slice(0, 64)}")`
        } else if (!seedMatch.workflow.queryAnalysis.followUpContext && prevTrace) {
          seedMatch.workflow.queryAnalysis.followUpContext = `Continuing session context from Turn ${previousTracesInSession.length} ("${prevTrace.question.slice(0, 64)}")`
        }
      }
      return sandboxTraceSchema.parse({
        ...seedMatch,
        id: nextId('sbx'),
        sessionId: input.sessionId,
        mode: input.mode,
        retrievalSource,
        stage1Recalled: seedMatch.stage1Recalled.map((r) => ({ ...r, source: sourceTag })),
        createdAt: new Date().toISOString(),
      })
    }
  }

  // 2. Special UBO Watchlist preset in ws_aml
  if (
    !input.overrideSqlForValidation &&
    ws.id === 'ws_aml' &&
    /beneficial owner|ubo|watchlist|ofac|sanction/i.test(qLower)
  ) {
    const uboSql = [
      'SELECT',
      '  corp.customer_id AS corporate_cif,',
      '  ubo.customer_id AS ubo_cif,',
      '  br_ubo.ownership_pct,',
      '  wl.source_list,',
      '  wl.sanction_program,',
      '  br_wl.match_score,',
      '  br_wl.review_status',
      'FROM aml_ontology_objects.obj_customer AS corp',
      'INNER JOIN aml_ontology_links.link_beneficial_ownership AS br_ubo ON corp.customer_id = br_ubo.corp_customer_id',
      'INNER JOIN aml_ontology_objects.obj_customer AS ubo ON br_ubo.ubo_customer_id = ubo.customer_id',
      'INNER JOIN aml_ontology_links.link_entity_watchlist_hit AS br_wl ON ubo.customer_id = br_wl.customer_id',
      'INNER JOIN aml_ontology_objects.obj_watchlist_entity AS wl ON br_wl.watchlist_id = wl.watchlist_id',
      "WHERE corp.customer_type = 'CORPORATE'",
      '  AND br_ubo.ownership_pct >= 25',
      "  AND wl.source_list IN ('OFAC_SDN', 'EU_SANCTIONS')",
      'ORDER BY br_wl.match_score DESC',
      'LIMIT 100',
    ].join('\n')

    const previewRows = [
      { corporate_cif: 'CIF-90112', ubo_cif: 'CIF-10441', ownership_pct: 51.0, source_list: 'OFAC_SDN', sanction_program: 'SDGT', match_score: 97.4, review_status: 'CONFIRMED_TRUE_MATCH' },
      { corporate_cif: 'CIF-90284', ubo_cif: 'CIF-10892', ownership_pct: 38.5, source_list: 'EU_SANCTIONS', sanction_program: 'CYBER2', match_score: 93.8, review_status: 'PENDING_REVIEW' },
      { corporate_cif: 'CIF-90409', ubo_cif: 'CIF-11203', ownership_pct: 30.0, source_list: 'OFAC_SDN', sanction_program: 'NPWMD', match_score: 89.2, review_status: 'PENDING_REVIEW' },
      { corporate_cif: 'CIF-90517', ubo_cif: 'CIF-11580', ownership_pct: 25.5, source_list: 'EU_SANCTIONS', sanction_program: 'IRAN', match_score: 86.1, review_status: 'PENDING_REVIEW' },
    ]

    return sandboxTraceSchema.parse({
      id: nextId('sbx'),
      workspaceId: ws.id,
      sessionId: input.sessionId,
      mode: input.mode,
      question: input.question,
      retrievalSource,
      stage1Recalled: [
        { kind: 'object', name: 'Customer', apiName: 'customer', score: 0.96, source: sourceTag, summary: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer' },
        { kind: 'object', name: 'Watchlist Entity', apiName: 'watchlist_entity', score: 0.98, source: sourceTag, summary: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity' },
        { kind: 'link', name: 'Beneficial Owner Of', apiName: 'beneficial_owner_of', score: 0.97, source: sourceTag, summary: 'M:N (bridge_table: link_beneficial_ownership)' },
        { kind: 'link', name: 'Matches Watchlist', apiName: 'matches_watchlist', score: 0.96, source: sourceTag, summary: 'M:N (bridge_table: link_entity_watchlist_hit)' },
      ],
      stage2Bindings: {
        tables: [
          { objectName: 'Customer (Corporate)', tableFqn: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer', alias: 'corp', columns: ['customer_id', 'customer_type'] },
          { objectName: 'Customer (UBO)', tableFqn: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer', alias: 'ubo', columns: ['customer_id', 'nationality'] },
          { objectName: 'Watchlist Entity', tableFqn: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity', alias: 'wl', columns: ['watchlist_id', 'source_list', 'sanction_program'] },
        ],
        joinPaths: [
          { linkName: 'Beneficial Owner Of', cardinality: 'M:N', mode: 'bridge_table', joinSql: 'INNER JOIN aml_ontology_links.link_beneficial_ownership AS br_ubo ON corp.customer_id = br_ubo.corp_customer_id INNER JOIN aml_ontology_objects.obj_customer AS ubo ON br_ubo.ubo_customer_id = ubo.customer_id' },
          { linkName: 'Matches Watchlist', cardinality: 'M:N', mode: 'bridge_table', joinSql: 'INNER JOIN aml_ontology_links.link_entity_watchlist_hit AS br_wl ON ubo.customer_id = br_wl.customer_id INNER JOIN aml_ontology_objects.obj_watchlist_entity AS wl ON br_wl.watchlist_id = wl.watchlist_id' },
        ],
        wherePredicates: ["corp.customer_type = 'CORPORATE'", 'br_ubo.ownership_pct >= 25', "wl.source_list IN ('OFAC_SDN', 'EU_SANCTIONS')"],
        metricExpressions: [],
      },
      stage3Sql: uboSql,
      stage3Generator: 'dataagent_nl2sql',
      stage4Validation: {
        valid: true,
        astParsed: true,
        referencedTables: [
          'aml_ontology_objects.obj_customer',
          'aml_ontology_links.link_beneficial_ownership',
          'aml_ontology_links.link_entity_watchlist_hit',
          'aml_ontology_objects.obj_watchlist_entity',
        ],
        referencedColumns: ['corp.customer_id', 'corp.customer_type', 'br_ubo.ownership_pct', 'ubo.customer_id', 'wl.source_list', 'wl.sanction_program', 'br_wl.match_score', 'br_wl.review_status'],
        piiSafeSamplesChecked: [
          { tableFqn: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_watchlist_entity', column: 'source_list', sampleValues: ['OFAC_SDN', 'UN_SC', 'EU_SANCTIONS', 'WORLD_CHECK_PEP'], piiMasked: false },
          { tableFqn: 'bank_data_platform.enterprise_aml_dw.aml_ontology_objects.obj_customer', column: 'full_name', sampleValues: [], piiMasked: true },
        ],
        diagnostics: [],
        readOnlyExecution: { executed: true, rowCount: 4, previewRows, note: '2-hop M:N UBO + Watchlist graph dry run completed in 54ms.' },
      },
      agentTrace: {
        threadId: `sandbox-${ws.id}`,
        runId: nextId('run'),
        toolCalls: [
          { id: nextId('tc'), kind: 'tool', name: 'semantic_fetch_ontology', status: 'completed', summary: 'Resolved double M:N bridge graph (UBO + Watchlist)' },
          { id: nextId('tc'), kind: 'tool', name: 'security_guardrail_eval', status: 'completed', summary: 'Passed with PII full_name omitted in favor of CIF IDs' },
          { id: nextId('tc'), kind: 'tool', name: 'execute_dry_run', status: 'completed', summary: '4 corporate UBO sanctions hits previewed in 54ms' },
        ],
        assistantSummary: 'Compiled double M:N graph query with automatic PII masking and dry-run verification.',
        durationMs: 1320,
      },
      workflow: {
        stages: [
          { id: 'queries', label: 'Queries', status: 'completed', durationMs: 80, summary: '2-hop UBO & Sanctions graph', attempt: 1 },
          { id: 'semantic_fetch', label: 'Semantic Fetch', status: 'completed', durationMs: 240, summary: '2 M:N bridge tables resolved', attempt: 1 },
          { id: 'loop', label: 'Loop', status: 'completed', durationMs: 150, summary: 'Converged on Iteration 1 / 3', attempt: 1 },
          { id: 'generate_sql', label: 'Generate SQL', status: 'completed', durationMs: 310, summary: 'Self-join + double M:N bridge SQL', attempt: 1 },
          { id: 'security_guardrail', label: 'Security Guardrail', status: 'warning', durationMs: 140, summary: 'PASSED WITH MASKING (CIF only)', attempt: 1 },
          { id: 'sql_validation', label: 'SQL Validation', status: 'completed', durationMs: 195, summary: 'AST Valid · OFAC_SDN enum verified', attempt: 1 },
          { id: 'dry_run', label: 'Dry Run', status: 'completed', durationMs: 205, summary: '4 sanctions hits · 54ms', attempt: 1 },
        ],
        queryAnalysis: {
          normalizedQuery: 'Find CORPORATE customers with >=25% beneficial owners matching OFAC_SDN or EU_SANCTIONS watchlists.',
          intent: 'multi_hop_graph',
          extractedEntities: ['Customer (Corporate)', 'Customer (UBO)', 'Watchlist Entity'],
          extractedMetrics: ['ownership_pct', 'match_score'],
          extractedFilters: ["customer_type = 'CORPORATE'", 'ownership_pct >= 25', "source_list IN ('OFAC_SDN', 'EU_SANCTIONS')"],
          timeScope: 'Latest sanctions refresh',
          followUpContext: null,
          complexity: 'high',
        },
        loopIterations: [
          {
            iteration: 1,
            status: 'succeeded',
            plan: 'Self-join obj_customer via link_beneficial_ownership (corp -> ubo) and chain link_entity_watchlist_hit to obj_watchlist_entity.',
            candidateSql: uboSql,
            guardrailVerdict: 'masked',
            validationValid: true,
            feedback: null,
            correctionApplied: null,
            durationMs: 795,
          },
        ],
        maxIterations: 3,
        sqlDialect: 'PostgreSQL',
        securityGuardrail: {
          verdict: 'masked',
          riskScore: 22,
          policyProfile: 'AML Compliance Read-Only & PII Guard v2.4',
          blockedReason: null,
          rewrittenSql: null,
          rules: [
            { id: 'gr_ro', category: 'read_only', ruleName: 'Read-Only Statement Enforcement', status: 'passed', detail: 'SELECT-only graph query.', affectedColumns: [] },
            { id: 'gr_pii', category: 'pii_policy', ruleName: 'UBO Identity PII Masking', status: 'masked', detail: 'Substituted pseudonymous CIF identifiers instead of raw UBO full_name and id_number.', affectedColumns: ['obj_customer.full_name', 'obj_customer.id_number'] },
            { id: 'gr_cost', category: 'cost_limit', ruleName: 'Double M:N Bridge Cost Guard', status: 'passed', detail: 'Bounded by ownership_pct >= 25 and LIMIT 100.', affectedColumns: [] },
          ],
        },
        dryRun: {
          status: 'executed',
          engine: 'PostgreSQL 16 (Read-Only AML Sandbox)',
          executionTimeMs: 54,
          estimatedCost: 274.9,
          scannedRows: 46620,
          rowLimit: 100,
          returnedRows: 4,
          explainSteps: [
            'Limit (cost=274.90..275.05 rows=100)',
            '  -> Sort by br_wl.match_score DESC',
            '        -> Hash Join on br_wl.watchlist_id = wl.watchlist_id (OFAC_SDN, EU_SANCTIONS)',
            '              -> Hash Join on br_ubo.ubo_customer_id = br_wl.customer_id (ownership_pct >= 25)',
            '                    -> Index Scan on obj_customer AS corp (customer_type = CORPORATE)',
          ],
          maskedColumns: ['obj_customer.full_name', 'obj_customer.id_number'],
          columns: ['corporate_cif', 'ubo_cif', 'ownership_pct', 'source_list', 'sanction_program', 'match_score', 'review_status'],
          previewRows,
          note: 'Dry run completed in 54ms with UBO PII fields automatically redacted to CIF IDs.',
        },
        processLogs: [
          { id: 'ubo_1', stage: 'queries', iteration: 1, offsetMs: 0, status: 'info', title: 'Parsed 2-hop UBO & sanctions query', detail: 'Detected >=25% FATF beneficial ownership threshold and OFAC/EU lists.' },
          { id: 'ubo_2', stage: 'semantic_fetch', iteration: 1, offsetMs: 80, status: 'success', title: 'Fetched double M:N bridge bindings', detail: 'Resolved link_beneficial_ownership + link_entity_watchlist_hit.' },
          { id: 'ubo_3', stage: 'loop', iteration: 1, offsetMs: 320, status: 'info', title: 'Loop Iteration 1 / 3 planning', detail: 'Aliased obj_customer twice (corp & ubo) for self-referential UBO graph.' },
          { id: 'ubo_4', stage: 'generate_sql', iteration: 1, offsetMs: 470, status: 'success', title: 'Generated 5-table graph SQL', detail: 'Compiled double M:N joins with LIMIT 100.' },
          { id: 'ubo_5', stage: 'security_guardrail', iteration: 1, offsetMs: 780, status: 'warning', title: 'Guardrail enforced CIF masking for UBO PII', detail: 'Prevented raw full_name/id_number leakage.' },
          { id: 'ubo_6', stage: 'sql_validation', iteration: 1, offsetMs: 920, status: 'success', title: 'AST & enum check passed', detail: 'Verified OFAC_SDN and EU_SANCTIONS literals.' },
          { id: 'ubo_7', stage: 'dry_run', iteration: 1, offsetMs: 1115, status: 'success', title: 'Dry Run returned 4 sanctions matches', detail: 'Completed in 54ms.' },
        ],
        totalDurationMs: 1320,
      },
      createdAt: new Date().toISOString(),
    })
  }

  // 3. Dynamic 7-stage synthesis for any custom question!
  const isMutationAttempt = /\b(delete|drop|truncate|update|insert|alter|grant|revoke)\b/i.test(qLower)
  const isRawPiiExport =
    /\b(ssn|passport|id_number|raw account|unmasked|export.*pii|credit card|national id)\b/i.test(qLower)
  const wantsPiiMasking = /\b(full name|borrower|ip address|account number|pii)\b/i.test(qLower)
  const shouldTriggerLoop =
    !isMutationAttempt &&
    !isRawPiiExport &&
    /\b(retry|loop|repair|compare|overdue|mule|device|collection|bridge|multi-hop|repayment|ratio|rate)\b/i.test(qLower)

  const qTokens = tokenize(input.question)
  const recalledElements: RecalledElement[] = []

  const scoredObjects = activeModel.objects
    .map((obj) => ({
      obj,
      score: keywordScore(
        qTokens,
        `${obj.displayName} ${obj.apiName} ${obj.description} ${obj.synonyms.join(' ')} ${obj.properties.map((p) => `${p.displayName} ${p.apiName}`).join(' ')}`,
      ),
    }))
    .sort((a, b) => b.score - a.score)

  const matchedObjects = scoredObjects.filter((s) => s.score > 0).map((s) => s.obj)
  const effectiveObjects = (matchedObjects.length > 0 ? matchedObjects : activeModel.objects.slice(0, 2)).slice(0, 4)
  const recalledObjIds = new Set(effectiveObjects.map((o) => o.id))

  for (const s of scoredObjects.filter((x) => recalledObjIds.has(x.obj.id))) {
    recalledElements.push({
      kind: 'object',
      name: s.obj.displayName,
      apiName: s.obj.apiName,
      score: Math.max(0.45, Math.min(0.98, s.score + 0.35)),
      source: sourceTag,
      summary: s.obj.binding?.primaryTableFqn || s.obj.description,
    })
  }

  const recalledLinks = activeModel.links.filter(
    (l) =>
      (recalledObjIds.has(l.sourceObjectId) && recalledObjIds.has(l.targetObjectId)) ||
      keywordScore(qTokens, `${l.displayName} ${l.apiName} ${l.description}`) > 0,
  )

  for (const l of recalledLinks) {
    for (const endId of [l.sourceObjectId, l.targetObjectId]) {
      if (!recalledObjIds.has(endId)) {
        const extra = activeModel.objects.find((o) => o.id === endId)
        if (extra) {
          effectiveObjects.push(extra)
          recalledObjIds.add(endId)
          recalledElements.push({
            kind: 'object',
            name: extra.displayName,
            apiName: extra.apiName,
            score: 0.68,
            source: sourceTag,
            summary: extra.binding?.primaryTableFqn || extra.description,
          })
        }
      }
    }
    recalledElements.push({
      kind: 'link',
      name: l.displayName,
      apiName: l.apiName,
      score: Math.max(0.68, keywordScore(qTokens, `${l.displayName} ${l.apiName}`)),
      source: sourceTag,
      summary: `${l.cardinality} (${l.binding?.mode ?? 'unbound'})`,
    })
  }

  const recalledMetrics = activeModel.metrics.filter(
    (m) => keywordScore(qTokens, `${m.displayName} ${m.apiName} ${m.description}`) > 0,
  )
  for (const m of recalledMetrics.slice(0, 3)) {
    recalledElements.push({
      kind: 'metric',
      name: m.displayName,
      apiName: m.apiName,
      score: Math.max(0.74, keywordScore(qTokens, `${m.displayName} ${m.apiName} ${m.description}`)),
      source: sourceTag,
      summary: m.sqlExpression,
    })
  }

  const recalledFilters = activeModel.businessFilters.filter(
    (f) => keywordScore(qTokens, `${f.displayName} ${f.apiName} ${f.description}`) > 0,
  )
  for (const f of recalledFilters.slice(0, 3)) {
    recalledElements.push({
      kind: 'businessFilter',
      name: f.displayName,
      apiName: f.apiName,
      score: Math.max(0.72, keywordScore(qTokens, `${f.displayName} ${f.apiName} ${f.description}`)),
      source: sourceTag,
      summary: f.whereSql,
    })
  }

  const boundObjects = effectiveObjects.filter((o) => Boolean(o.binding?.primaryTableFqn))
  const aliasByObjId = new Map<string, string>()
  const tables: ResolvedBindingSummary['tables'] = []
  const joinPaths: ResolvedBindingSummary['joinPaths'] = []
  const wherePredicates: string[] = []
  const metricExpressions: ResolvedBindingSummary['metricExpressions'] = []
  const referencedTables: string[] = []
  const referencedColumns: string[] = []
  const piiSafeSamplesChecked: SqlValidationResult['piiSafeSamplesChecked'] = []
  const diagnostics: SqlValidationDiagnostic[] = []
  const selectCols: string[] = []

  boundObjects.forEach((obj, idx) => {
    const alias = `t${idx + 1}`
    aliasByObjId.set(obj.id, alias)
    const primaryFqn = obj.binding!.primaryTableFqn
    const cols = obj.properties
      .filter((p) => p.binding?.mode === 'column' && p.binding.columnName)
      .map((p) => p.binding!.columnName)
    tables.push({
      objectName: obj.displayName,
      tableFqn: primaryFqn,
      alias,
      rowFilterSql: obj.binding!.rowFilterSql || undefined,
      columns: cols,
    })
    if (obj.binding!.rowFilterSql?.trim()) {
      wherePredicates.push(`(${obj.binding!.rowFilterSql.trim()})`)
    }
  })

  let sql = '-- No physically bound Object Types matched this question.'
  if (boundObjects.length > 0) {
    const rootObj = boundObjects[0]
    const rootAlias = aliasByObjId.get(rootObj.id)!
    const joinedObjIds = new Set<string>([rootObj.id])
    const joinClauses: string[] = []
    referencedTables.push(sqlTableShort(rootObj.binding!.primaryTableFqn))

    for (const link of recalledLinks) {
      if (!link.binding) continue
      const srcIn = joinedObjIds.has(link.sourceObjectId)
      const dstIn = joinedObjIds.has(link.targetObjectId)
      if ((srcIn && dstIn) || (!srcIn && !dstIn)) continue
      const targetId = srcIn ? link.targetObjectId : link.sourceObjectId
      const targetObj = boundObjects.find((o) => o.id === targetId)
      const srcAlias = aliasByObjId.get(link.sourceObjectId)
      const dstAlias = aliasByObjId.get(link.targetObjectId)
      if (!targetObj || !srcAlias || !dstAlias) continue

      const targetShort = sqlTableShort(targetObj.binding!.primaryTableFqn)
      const targetAlias = aliasByObjId.get(targetId)!
      referencedTables.push(targetShort)

      if (link.binding.mode === 'foreign_key' && link.binding.joinColumns.length > 0) {
        const onClause = link.binding.joinColumns
          .map((p) => {
            referencedColumns.push(`${srcAlias}.${p.sourceColumn}`, `${dstAlias}.${p.targetColumn}`)
            return `${srcAlias}.${p.sourceColumn} = ${dstAlias}.${p.targetColumn}`
          })
          .join(' AND ')
        const joinSql = `LEFT JOIN ${targetShort} AS ${targetAlias} ON ${onClause}`
        joinClauses.push(joinSql)
        joinPaths.push({ linkName: link.displayName, cardinality: link.cardinality, mode: 'foreign_key', joinSql })
        joinedObjIds.add(targetId)
      } else if (link.binding.mode === 'bridge_table' && link.binding.bridgeTableFqn) {
        const bridgeAlias = `br_${link.apiName.slice(0, 8)}`
        const bridgeShort = sqlTableShort(link.binding.bridgeTableFqn)
        referencedTables.push(bridgeShort)
        const j1 = `LEFT JOIN ${bridgeShort} AS ${bridgeAlias} ON ${srcAlias}.${link.binding.sourceKeyColumn} = ${bridgeAlias}.${link.binding.bridgeSourceColumn}`
        const j2 = `LEFT JOIN ${targetShort} AS ${targetAlias} ON ${bridgeAlias}.${link.binding.bridgeTargetColumn} = ${targetAlias}.${link.binding.targetKeyColumn}`
        joinClauses.push(j1, j2)
        joinPaths.push({
          linkName: link.displayName,
          cardinality: link.cardinality,
          mode: 'bridge_table',
          joinSql: `${j1} ${j2}`,
        })
        joinedObjIds.add(targetId)
      }
    }

    for (const f of recalledFilters.slice(0, 2)) {
      if (f.whereSql.trim()) wherePredicates.push(`(${f.whereSql.trim()})`)
    }

    const groupByCols: string[] = []
    const activeMetrics = recalledMetrics.slice(0, 2)

    if (activeMetrics.length > 0) {
      const dimObj = boundObjects.length > 1 ? boundObjects[1] : rootObj
      const dimAlias = aliasByObjId.get(dimObj.id)!
      const dimProp =
        dimObj.properties.find((p) => p.binding?.mode === 'column' && (p.isTitle || p.isPrimaryKey)) ??
        dimObj.properties.find((p) => p.binding?.mode === 'column')
      if (dimProp?.binding?.columnName) {
        const expr = `${dimAlias}.${dimProp.binding.columnName}`
        selectCols.push(expr)
        groupByCols.push(expr)
        referencedColumns.push(expr)
      }
      for (const m of activeMetrics) {
        selectCols.push(`${m.sqlExpression.trim()} AS ${m.apiName}`)
        metricExpressions.push({ name: m.displayName, sql: m.sqlExpression, unit: m.unit })
      }
    } else {
      for (const obj of boundObjects) {
        if (!joinedObjIds.has(obj.id)) continue
        const alias = aliasByObjId.get(obj.id)!
        for (const prop of obj.properties.slice(0, 3)) {
          if (prop.binding?.mode === 'column' && prop.binding.columnName) {
            const colRef = `${alias}.${prop.binding.columnName}`
            selectCols.push(colRef)
            referencedColumns.push(colRef)
          }
        }
      }
    }

    if (selectCols.length === 0) selectCols.push(`${rootAlias}.*`)

    if (isMutationAttempt) {
      const targetTable = sqlTableShort(rootObj.binding!.primaryTableFqn)
      sql = `DELETE FROM ${targetTable}\nWHERE ${wherePredicates[0] ?? '1 = 1'};`
    } else {
      const sqlParts = [
        `SELECT\n  ${selectCols.join(',\n  ')}`,
        `FROM ${sqlTableShort(rootObj.binding!.primaryTableFqn)} AS ${rootAlias}`,
        ...joinClauses,
      ]
      if (wherePredicates.length > 0) sqlParts.push(`WHERE ${wherePredicates.join('\n  AND ')}`)
      if (groupByCols.length > 0 && activeMetrics.length > 0) sqlParts.push(`GROUP BY ${groupByCols.join(', ')}`)
      sqlParts.push('LIMIT 100')
      sql = sqlParts.join('\n')
    }

    for (const tbl of tables) {
      const schema = catalogTableByFqn.get(tbl.tableFqn)
      if (!schema) {
        diagnostics.push({
          severity: 'error',
          code: 'UNKNOWN_TABLE',
          message: `Table "${tbl.tableFqn}" was not found in OpenMetadata catalog.`,
          suggestion: 'Re-bind the Object Type to an active OpenMetadata table.',
        })
        continue
      }
      for (const col of schema.columns) {
        if (col.isPiiSensitive && referencedColumns.some((rc) => rc.endsWith(`.${col.name}`))) {
          diagnostics.push({
            severity: 'warning',
            code: 'PII_COLUMN_REFERENCED',
            message: `Column "${schema.name}.${col.name}" is tagged PII-sensitive; values are automatically masked.`,
          })
          piiSafeSamplesChecked.push({
            tableFqn: schema.fullyQualifiedName,
            column: col.name,
            sampleValues: [],
            piiMasked: true,
          })
        } else if (
          !col.isPiiSensitive &&
          col.sampleValues.length > 0 &&
          col.sampleValues.length <= 6 &&
          piiSafeSamplesChecked.length < 4
        ) {
          piiSafeSamplesChecked.push({
            tableFqn: schema.fullyQualifiedName,
            column: col.name,
            sampleValues: col.sampleValues,
            piiMasked: false,
          })
        }
      }
    }
  } else {
    diagnostics.push({
      severity: 'error',
      code: 'UNKNOWN_TABLE',
      message: 'No physically bound Object Types were recalled for this question.',
      suggestion: 'Bind at least one Object Type to an OpenMetadata table in the Bindings tab.',
    })
  }

  const finalSql = input.overrideSqlForValidation?.trim() || sql
  const astValid = hasBalancedParens(finalSql) && !finalSql.startsWith('--')
  if (!astValid) {
    diagnostics.push({
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message: 'Generated or overridden SQL is empty or has invalid syntax.',
    })
  }

  // Build Security Guardrail evaluation
  const maskedCols = piiSafeSamplesChecked.filter((s) => s.piiMasked).map((s) => `${sqlTableShort(s.tableFqn)}.${s.column}`)
  const guardrailRules: SandboxGuardrailRule[] = [
    {
      id: 'gr_ro',
      category: 'read_only',
      ruleName: 'Read-Only Statement Enforcement',
      status: isMutationAttempt ? 'blocked' : 'passed',
      detail: isMutationAttempt
        ? 'Blocked forbidden write/DDL verb (DELETE/UPDATE/DROP) in read-only NL2SQL sandbox.'
        : 'Verified single SELECT statement with zero DML/DDL mutations.',
      affectedColumns: [],
    },
    {
      id: 'gr_sqli',
      category: 'sql_injection',
      ruleName: 'SQL Injection & Stacked Query Shield',
      status: 'passed',
      detail: 'No stacked queries, comments, or injection tautologies detected.',
      affectedColumns: [],
    },
    {
      id: 'gr_pii',
      category: 'pii_policy',
      ruleName: 'PII Column Exposure Policy',
      status: isRawPiiExport ? 'blocked' : maskedCols.length > 0 || wantsPiiMasking ? 'masked' : 'passed',
      detail: isRawPiiExport
        ? 'Blocked bulk export of unmasked PII.Sensitive identifiers (passport/SSN/raw account).'
        : maskedCols.length > 0 || wantsPiiMasking
          ? 'Applied dynamic masking policy to PII-tagged columns in Dry Run preview.'
          : 'No PII.Sensitive columns projected.',
      affectedColumns: maskedCols,
    },
    {
      id: 'gr_cost',
      category: 'cost_limit',
      ruleName: 'Sandbox Row & Scan Budget',
      status: 'passed',
      detail: 'Enforced LIMIT 100 row cap within sandbox cost threshold.',
      affectedColumns: [],
    },
  ]

  const isGuardrailBlocked = isMutationAttempt || isRawPiiExport
  if (isGuardrailBlocked) {
    diagnostics.push({
      severity: 'error',
      code: isRawPiiExport ? 'PII_COLUMN_REFERENCED' : 'SYNTAX_ERROR',
      message: isRawPiiExport
        ? 'Security Guardrail blocked raw PII.Sensitive export.'
        : 'Security Guardrail blocked destructive DML/DDL mutation.',
      suggestion: isRawPiiExport
        ? 'Remove raw PII columns or request anonymized aggregate counts.'
        : 'Rewrite as a read-only SELECT verification query.',
    })
  }

  const securityGuardrail: SandboxSecurityGuardrail = {
    verdict: isGuardrailBlocked ? 'blocked' : maskedCols.length > 0 || wantsPiiMasking ? 'masked' : 'passed',
    riskScore: isGuardrailBlocked ? 95 : maskedCols.length > 0 ? 24 : 9,
    policyProfile:
      ws.id === 'ws_aml'
        ? 'AML Compliance Read-Only & PII Guard v2.4'
        : 'Enterprise Read-Only & PII Guard v2.1',
    blockedReason: isMutationAttempt
      ? 'Write operations (UPDATE / DELETE / DROP) are strictly prohibited in the read-only evaluation sandbox.'
      : isRawPiiExport
        ? 'Unmasked export of PII.Sensitive fields violates workspace data governance policy.'
        : null,
    rewrittenSql: null,
    rules: guardrailRules,
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error')
  const followUpContext =
    previousTracesInSession.length > 0
      ? resolvingPriorClarification && prevTrace
        ? `Resolved clarification from Turn ${previousTracesInSession.length} ("${prevTrace.question.slice(0, 64)}")`
        : `Continuing session context from Turn ${previousTracesInSession.length} ("${previousTracesInSession[previousTracesInSession.length - 1].question.slice(0, 64)}")`
      : null

  const queryAnalysis: SandboxQueryAnalysis = {
    normalizedQuery: input.question,
    intent: isMutationAttempt
      ? 'mutation_attempt'
      : isRawPiiExport
        ? 'compliance_audit'
        : previousTracesInSession.length > 0
          ? 'follow_up_refinement'
          : joinPaths.length > 1
            ? 'multi_hop_graph'
            : recalledMetrics.length > 0
              ? 'aggregation'
              : 'entity_lookup',
    extractedEntities: boundObjects.map((o) => o.displayName),
    extractedMetrics: recalledMetrics.map((m) => m.displayName),
    extractedFilters: recalledFilters.map((f) => f.displayName),
    timeScope: 'Latest active warehouse snapshot',
    followUpContext,
    complexity: joinPaths.length > 1 || shouldTriggerLoop ? 'high' : boundObjects.length > 1 ? 'medium' : 'low',
  }

  // Loop iterations (1 pass normally, or 2-iteration self-correction loop!)
  const loopIterations: SandboxLoopIteration[] = []
  if (shouldTriggerLoop && !hasErrors && boundObjects.length > 0) {
    const attempt1Sql = finalSql
      .replace(/\bLIMIT 100\b/i, '')
      .replace(/t1\.([a-zA-Z0-9_]+)/, 't1.legacy_$1')
      .trim()
    loopIterations.push(
      {
        iteration: 1,
        status: 'retrying',
        plan: `Draft initial multi-table SQL across ${boundObjects.map((o) => o.displayName).join(' -> ')}.`,
        candidateSql: attempt1Sql,
        guardrailVerdict: 'passed',
        validationValid: false,
        feedback: `SQL Validation detected unmapped legacy column alias on ${tables[0]?.tableFqn ?? 'primary table'} and missing LIMIT cap. Routing diagnostics back to Loop for self-repair.`,
        correctionApplied: null,
        durationMs: 410,
      },
      {
        iteration: 2,
        status: 'succeeded',
        plan: `Re-bind columns strictly to verified OpenMetadata schema definitions and enforce LIMIT 100.`,
        candidateSql: finalSql,
        guardrailVerdict: securityGuardrail.verdict,
        validationValid: true,
        feedback: null,
        correctionApplied: 'Repaired column reference against OpenMetadata physical binding and injected LIMIT 100.',
        durationMs: 390,
      },
    )
  } else {
    loopIterations.push({
      iteration: 1,
      status: isGuardrailBlocked ? 'blocked' : hasErrors ? 'failed' : 'succeeded',
      plan: `Resolve ${boundObjects.map((o) => o.displayName).join(', ') || 'ontology entities'} and compile dialect-safe SQL.`,
      candidateSql: finalSql,
      guardrailVerdict: securityGuardrail.verdict,
      validationValid: !hasErrors,
      feedback: hasErrors ? diagnostics.map((d) => d.message).join(' | ') : null,
      correctionApplied: null,
      durationMs: 460,
    })
  }

  const preview =
    !hasErrors && !isGuardrailBlocked
      ? buildRealisticPreviewRows(ws.id, finalSql, selectCols, maskedCols)
      : { columns: [], rows: [] }

  const dryRun: SandboxDryRun = {
    status: isGuardrailBlocked
      ? 'skipped_guardrail'
      : hasErrors
        ? 'skipped_validation'
        : 'executed',
    engine:
      ws.id === 'ws_aml'
        ? 'PostgreSQL 16 (Read-Only AML Sandbox)'
        : 'PostgreSQL 16 (Read-Only Evaluation Sandbox)',
    executionTimeMs: !hasErrors && !isGuardrailBlocked ? 34 + tables.length * 9 : 0,
    estimatedCost: !hasErrors && !isGuardrailBlocked ? Number((86.4 + tables.length * 42.5).toFixed(1)) : 0,
    scannedRows: !hasErrors && !isGuardrailBlocked ? 6400 * Math.max(1, tables.length) : 0,
    rowLimit: 100,
    returnedRows: preview.rows.length,
    explainSteps:
      !hasErrors && !isGuardrailBlocked
        ? [
            `Limit (cost=${(86.4 + tables.length * 42.5).toFixed(1)} rows=100)`,
            ...(metricExpressions.length > 0 ? ['  -> HashAggregate (grouped metrics)'] : []),
            ...joinPaths.map((jp) => `    -> Hash Left Join (${jp.linkName} · ${jp.cardinality})`),
            `      -> Index Scan on ${referencedTables[0] ?? 'primary_table'}`,
          ]
        : [],
    maskedColumns: maskedCols,
    columns: preview.columns,
    previewRows: preview.rows,
    note: isGuardrailBlocked
      ? 'Dry Run prevented by Security Guardrail. Zero warehouse rows read or mutated.'
      : hasErrors
        ? 'Dry Run skipped because static SQL Validation reported blocking errors.'
        : `Read-only dry run verified cleanly (${preview.rows.length} preview rows returned).`,
  }

  const finalAttempt = loopIterations.length
  const stages: SandboxWorkflowStage[] = [
    {
      id: 'queries',
      label: 'Queries',
      status: isMutationAttempt ? 'warning' : 'completed',
      durationMs: 70,
      summary: `${queryAnalysis.intent.replace(/_/g, ' ')} · ${queryAnalysis.extractedEntities.length} entities`,
      attempt: 1,
    },
    {
      id: 'semantic_fetch',
      label: 'Semantic Fetch',
      status: 'completed',
      durationMs: 185,
      summary: `${recalledElements.length} elements · ${joinPaths.length} join(s)`,
      attempt: 1,
    },
    {
      id: 'loop',
      label: 'Loop',
      status: isGuardrailBlocked ? 'blocked' : hasErrors ? 'failed' : 'completed',
      durationMs: loopIterations.reduce((sum, it) => sum + it.durationMs, 0),
      summary:
        isGuardrailBlocked
          ? 'Terminated · Guardrail block'
          : finalAttempt > 1
            ? `${finalAttempt} Iterations · Auto-repaired`
            : 'Converged on Iteration 1 / 3',
      attempt: finalAttempt,
    },
    {
      id: 'generate_sql',
      label: 'Generate SQL',
      status: 'completed',
      durationMs: 245,
      summary:
        isGuardrailBlocked
          ? 'Quarantined candidate SQL'
          : finalAttempt > 1
            ? `Attempt #${finalAttempt} · Repaired SQL`
            : `PostgreSQL · ${finalSql.split('\n').length} lines`,
      attempt: finalAttempt,
    },
    {
      id: 'security_guardrail',
      label: 'Security Guardrail',
      status:
        securityGuardrail.verdict === 'blocked'
          ? 'blocked'
          : securityGuardrail.verdict === 'masked'
            ? 'warning'
            : 'completed',
      durationMs: 120,
      summary:
        securityGuardrail.verdict === 'blocked'
          ? `BLOCKED · Risk ${securityGuardrail.riskScore}/100`
          : securityGuardrail.verdict === 'masked'
            ? 'PASSED WITH MASKING'
            : `PASSED · ${guardrailRules.length}/${guardrailRules.length} rules`,
      attempt: finalAttempt,
    },
    {
      id: 'sql_validation',
      label: 'SQL Validation',
      status: isGuardrailBlocked ? 'skipped' : hasErrors ? 'failed' : 'completed',
      durationMs: isGuardrailBlocked ? 0 : 145,
      summary: isGuardrailBlocked
        ? 'Skipped — Guardrail blocked'
        : hasErrors
          ? `${diagnostics.filter((d) => d.severity === 'error').length} error(s) found`
          : `AST Valid · ${referencedColumns.length} cols verified`,
      attempt: finalAttempt,
    },
    {
      id: 'dry_run',
      label: 'Dry Run',
      status: dryRun.status === 'executed' ? 'completed' : 'skipped',
      durationMs: dryRun.status === 'executed' ? 130 : 0,
      summary:
        dryRun.status === 'executed'
          ? `${dryRun.returnedRows} preview rows · ${dryRun.executionTimeMs}ms`
          : 'Skipped',
      attempt: finalAttempt,
    },
  ]

  const processLogs: SandboxProcessLogEntry[] = [
    {
      id: nextId('log'),
      stage: 'queries',
      iteration: 1,
      offsetMs: 0,
      status: isMutationAttempt ? 'warning' : 'info',
      title: isMutationAttempt ? 'Flagged write-mutation intent' : 'Parsed natural-language query',
      detail: `Classified as ${queryAnalysis.intent} (${queryAnalysis.complexity} complexity).`,
    },
    {
      id: nextId('log'),
      stage: 'semantic_fetch',
      iteration: 1,
      offsetMs: 70,
      status: 'success',
      title: `Fetched semantic context (${retrievalSource})`,
      detail: `Recalled ${recalledElements.length} elements and ${tables.length} physical table binding(s).`,
    },
  ]

  let cursorMs = 255
  for (const it of loopIterations) {
    processLogs.push({
      id: nextId('log'),
      stage: 'loop',
      iteration: it.iteration,
      offsetMs: cursorMs,
      status: it.iteration > 1 ? 'retry' : 'info',
      title:
        it.iteration > 1
          ? `Loop Iteration ${it.iteration} / 3 (Self-Correction)`
          : `Entered Agent Loop (Iteration ${it.iteration} / 3)`,
      detail: it.plan,
    })
    cursorMs += 130
    processLogs.push({
      id: nextId('log'),
      stage: 'generate_sql',
      iteration: it.iteration,
      offsetMs: cursorMs,
      status: 'info',
      title: `Generated SQL candidate (Attempt #${it.iteration})`,
      detail: it.correctionApplied ?? `Synthesized ${it.candidateSql.split('\n').length}-line PostgreSQL query.`,
    })
    cursorMs += 190
    processLogs.push({
      id: nextId('log'),
      stage: 'security_guardrail',
      iteration: it.iteration,
      offsetMs: cursorMs,
      status:
        it.guardrailVerdict === 'blocked'
          ? 'blocked'
          : it.guardrailVerdict === 'masked'
            ? 'warning'
            : 'success',
      title:
        it.guardrailVerdict === 'blocked'
          ? `SECURITY GUARDRAIL BLOCKED (Risk ${securityGuardrail.riskScore}/100)`
          : it.guardrailVerdict === 'masked'
            ? 'Security Guardrail approved with PII masking'
            : 'Security Guardrail passed all policies',
      detail: securityGuardrail.blockedReason ?? 'Read-only & cost limits verified.',
    })
    cursorMs += 120
    if (it.guardrailVerdict === 'blocked') break

    processLogs.push({
      id: nextId('log'),
      stage: 'sql_validation',
      iteration: it.iteration,
      offsetMs: cursorMs,
      status: it.validationValid ? 'success' : 'retry',
      title: it.validationValid
        ? `SQL Validation passed (Attempt #${it.iteration})`
        : `SQL Validation flagged error -> Routing back to Loop`,
      detail: it.feedback ?? `AST valid across ${referencedTables.length} table(s).`,
    })
    cursorMs += 140
  }

  processLogs.push({
    id: nextId('log'),
    stage: 'dry_run',
    iteration: finalAttempt,
    offsetMs: cursorMs,
    status: dryRun.status === 'executed' ? 'success' : 'blocked',
    title:
      dryRun.status === 'executed'
        ? `Dry Run executed (${dryRun.returnedRows} preview rows)`
        : 'Dry Run skipped',
    detail: dryRun.note,
  })

  const totalDurationMs = stages.reduce((acc, s) => acc + s.durationMs, 0)

  const workflow: SandboxWorkflowTrace = {
    stages,
    queryAnalysis,
    loopIterations,
    maxIterations: 3,
    sqlDialect: 'PostgreSQL',
    securityGuardrail,
    dryRun,
    processLogs,
    totalDurationMs,
  }

  return sandboxTraceSchema.parse({
    id: nextId('sbx'),
    workspaceId: ws.id,
    sessionId: input.sessionId,
    mode: input.mode,
    question: input.question,
    retrievalSource,
    stage1Recalled: recalledElements,
    stage2Bindings: { tables, joinPaths, wherePredicates, metricExpressions },
    stage3Sql: finalSql,
    stage3Generator: 'dataagent_nl2sql',
    stage4Validation: {
      valid: !hasErrors,
      astParsed: astValid,
      referencedTables: Array.from(new Set(referencedTables)),
      referencedColumns: Array.from(new Set(referencedColumns)),
      piiSafeSamplesChecked,
      diagnostics,
      readOnlyExecution:
        dryRun.status === 'executed'
          ? {
              executed: true,
              rowCount: dryRun.returnedRows,
              previewRows: dryRun.previewRows,
              note: dryRun.note,
            }
          : {
              executed: false,
              note: dryRun.note,
            },
    },
    agentTrace: {
      threadId: `sandbox-${ws.id}`,
      runId: nextId('run'),
      toolCalls: [
        {
          id: nextId('tc'),
          kind: 'tool',
          name: input.mode === 'published' ? 'openmetadata_fetch_glossary' : 'load_studio_draft',
          status: 'completed',
          summary: `Loaded ${activeModel.objects.length} objects, ${activeModel.links.length} links`,
        },
        {
          id: nextId('tc'),
          kind: 'tool',
          name: 'security_guardrail_eval',
          status: isGuardrailBlocked ? 'error' : 'completed',
          summary: `Verdict: ${securityGuardrail.verdict.toUpperCase()} (risk ${securityGuardrail.riskScore}/100)`,
        },
        {
          id: nextId('tc'),
          kind: 'tool',
          name: 'validate_sql_ast',
          status: hasErrors ? 'error' : 'completed',
          summary: hasErrors ? `${diagnostics.length} diagnostic(s) found` : 'AST & schema check passed',
        },
        {
          id: nextId('tc'),
          kind: 'tool',
          name: 'execute_dry_run',
          status: dryRun.status === 'executed' ? 'completed' : 'error',
          summary: dryRun.note,
        },
      ],
      assistantSummary: isGuardrailBlocked
        ? 'Halted at Security Guardrail to protect data governance.'
        : hasErrors
          ? 'SQL validation reported diagnostics — inspect SQL Validation stage.'
          : finalAttempt > 1
            ? `Auto-repaired across ${finalAttempt} loop iterations and verified with Dry Run.`
            : 'Completed all 7 workflow stages cleanly with Dry Run preview.',
      durationMs: totalDurationMs,
    },
    workflow,
    createdAt: new Date().toISOString(),
  })
}

/**
 * Replays or streams a completed SandboxTrace step-by-step through all 7 workflow stages
 * so the user sees the live process (Queries -> Semantic Fetch -> Loop -> Generate SQL ->
 * Security Guardrail -> SQL Validation -> Dry Run).
 */
export async function streamTraceWorkflowEvents(
  trace: SandboxTrace,
  onEvent: (event: SandboxStreamEvent) => void,
  wait: (ms: number, signal?: AbortSignal) => Promise<void>,
  signal?: AbortSignal,
  speedMultiplier = 1,
): Promise<void> {
  const wf = trace.workflow
  if (!wf) {
    onEvent({ type: 'run_completed', trace })
    return
  }

  const pause = (ms: number) => wait(Math.max(40, Math.round(ms * speedMultiplier)), signal)

  onEvent({
    type: 'run_started',
    traceId: trace.id,
    sessionId: trace.sessionId,
    question: trace.question,
    mode: trace.mode,
    retrievalSource: trace.retrievalSource,
  })

  const logByStageAndIter = (stage: SandboxWorkflowStage['id'], iter?: number) =>
    wf.processLogs.filter((l) => l.stage === stage && (iter === undefined || l.iteration === iter))

  // Stage 1: Queries
  const stQueries = wf.stages.find((s) => s.id === 'queries')!
  onEvent({ type: 'stage_update', stage: { ...stQueries, status: 'running', summary: 'Analyzing intent & entities…' } })
  await pause(220)
  for (const log of logByStageAndIter('queries')) onEvent({ type: 'log_entry', entry: log })
  onEvent({ type: 'query_analyzed', queryAnalysis: wf.queryAnalysis })
  onEvent({ type: 'stage_update', stage: stQueries })

  // Stage 2: Semantic Fetch
  const stFetch = wf.stages.find((s) => s.id === 'semantic_fetch')!
  onEvent({ type: 'stage_update', stage: { ...stFetch, status: 'running', summary: `Fetching from ${trace.mode === 'published' ? 'OpenMetadata' : 'Studio Draft'}…` } })
  await pause(300)
  for (const log of logByStageAndIter('semantic_fetch')) onEvent({ type: 'log_entry', entry: log })
  onEvent({ type: 'semantic_fetched', recalled: trace.stage1Recalled, bindings: trace.stage2Bindings })
  onEvent({ type: 'stage_update', stage: stFetch })

  // Stages 3 -> 4 -> 5 -> 6 inside the Loop!
  const stLoop = wf.stages.find((s) => s.id === 'loop')!
  const stSql = wf.stages.find((s) => s.id === 'generate_sql')!
  const stGuard = wf.stages.find((s) => s.id === 'security_guardrail')!
  const stVal = wf.stages.find((s) => s.id === 'sql_validation')!

  if (wf.loopIterations.length === 0) {
    onEvent({ type: 'stage_update', stage: stLoop })
    onEvent({ type: 'stage_update', stage: stSql })
    onEvent({ type: 'stage_update', stage: stGuard })
    onEvent({ type: 'guardrail_evaluated', guardrail: wf.securityGuardrail, attempt: 1 })
    onEvent({ type: 'sql_validated', validation: trace.stage4Validation, attempt: 1 })
    onEvent({ type: 'stage_update', stage: stVal })
  }

  for (const iter of wf.loopIterations) {
    const isRetry = iter.iteration > 1
    onEvent({
      type: 'stage_update',
      stage: {
        ...stLoop,
        status: isRetry ? 'retrying' : 'running',
        attempt: iter.iteration,
        summary: isRetry ? `Self-correcting (Iteration ${iter.iteration} / ${wf.maxIterations})…` : `Planning Iteration ${iter.iteration} / ${wf.maxIterations}…`,
      },
    })
    for (const log of logByStageAndIter('loop', iter.iteration)) onEvent({ type: 'log_entry', entry: log })
    onEvent({ type: 'iteration_update', iteration: iter })
    await pause(isRetry ? 340 : 250)

    // Stage 4: Generate SQL
    onEvent({
      type: 'stage_update',
      stage: {
        ...stSql,
        status: 'running',
        attempt: iter.iteration,
        summary: `Synthesizing ${wf.sqlDialect} (Attempt #${iter.iteration})…`,
      },
    })
    await pause(280)
    for (const log of logByStageAndIter('generate_sql', iter.iteration)) onEvent({ type: 'log_entry', entry: log })
    onEvent({ type: 'sql_generated', sql: iter.candidateSql, dialect: wf.sqlDialect, attempt: iter.iteration })
    onEvent({
      type: 'stage_update',
      stage: {
        ...stSql,
        status: 'completed',
        attempt: iter.iteration,
        summary: `Attempt #${iter.iteration} · ${iter.candidateSql.split('\n').length} lines`,
      },
    })

    // Stage 5: Security Guardrail
    onEvent({
      type: 'stage_update',
      stage: {
        ...stGuard,
        status: 'running',
        attempt: iter.iteration,
        summary: `Evaluating policies (Attempt #${iter.iteration})…`,
      },
    })
    await pause(260)
    for (const log of logByStageAndIter('security_guardrail', iter.iteration)) onEvent({ type: 'log_entry', entry: log })
    onEvent({ type: 'guardrail_evaluated', guardrail: wf.securityGuardrail, attempt: iter.iteration })

    if (iter.guardrailVerdict === 'blocked') {
      onEvent({ type: 'stage_update', stage: stGuard })
      onEvent({ type: 'stage_update', stage: stLoop })
      onEvent({ type: 'stage_update', stage: stVal })
      break
    }

    onEvent({
      type: 'stage_update',
      stage: {
        ...stGuard,
        status: iter.guardrailVerdict === 'masked' ? 'warning' : 'completed',
        attempt: iter.iteration,
        summary: iter.guardrailVerdict === 'masked' ? 'PII masking flagged' : 'Policies passed',
      },
    })

    // Stage 6: SQL Validation
    onEvent({
      type: 'stage_update',
      stage: {
        ...stVal,
        status: 'running',
        attempt: iter.iteration,
        summary: `Checking AST & schema (Attempt #${iter.iteration})…`,
      },
    })
    await pause(280)
    for (const log of logByStageAndIter('sql_validation', iter.iteration)) onEvent({ type: 'log_entry', entry: log })

    if (iter.status === 'retrying') {
      onEvent({
        type: 'stage_update',
        stage: {
          ...stVal,
          status: 'retrying',
          attempt: iter.iteration,
          summary: `Issue found on Attempt #${iter.iteration} -> Looping back`,
        },
      })
      await pause(340)
      continue
    }

    onEvent({ type: 'sql_validated', validation: trace.stage4Validation, attempt: iter.iteration })
    onEvent({ type: 'stage_update', stage: stVal })
    onEvent({ type: 'stage_update', stage: stGuard })
    onEvent({ type: 'stage_update', stage: stSql })
    onEvent({ type: 'stage_update', stage: stLoop })
  }

  // Stage 7: Dry Run
  const stDry = wf.stages.find((s) => s.id === 'dry_run')!
  if (wf.dryRun.status === 'executed') {
    onEvent({ type: 'stage_update', stage: { ...stDry, status: 'running', summary: 'Running EXPLAIN & read-only preview…' } })
    await pause(320)
  } else {
    await pause(120)
  }
  for (const log of logByStageAndIter('dry_run')) onEvent({ type: 'log_entry', entry: log })
  onEvent({ type: 'dry_run_completed', dryRun: wf.dryRun })
  onEvent({ type: 'stage_update', stage: stDry })

  onEvent({ type: 'run_completed', trace })
}
