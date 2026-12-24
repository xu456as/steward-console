import { z } from 'zod'

export const sandboxModeSchema = z.enum(['draft', 'published'])
export type SandboxMode = z.infer<typeof sandboxModeSchema>

export const sandboxQueryInputSchema = z.object({
  workspaceId: z.string().min(1),
  sessionId: z.string().optional(),
  mode: sandboxModeSchema.default('draft'),
  versionId: z.string().nullable().optional(),
  question: z.string().trim().min(1, 'Ask a natural-language business question'),
  overrideSqlForValidation: z.string().optional(),
})
export type SandboxQueryInput = z.infer<typeof sandboxQueryInputSchema>

export const recalledElementSchema = z.object({
  kind: z.enum(['object', 'link', 'metric', 'businessFilter']),
  name: z.string(),
  apiName: z.string(),
  score: z.number(),
  source: z.enum(['studio_draft', 'openmetadata_api']),
  sourceFqn: z.string().optional(),
  summary: z.string().default(''),
})
export type RecalledElement = z.infer<typeof recalledElementSchema>

export const resolvedJoinPathSchema = z.object({
  linkName: z.string(),
  cardinality: z.string(),
  mode: z.string(),
  joinSql: z.string(),
})
export type ResolvedJoinPath = z.infer<typeof resolvedJoinPathSchema>

export const resolvedBindingSummarySchema = z.object({
  tables: z.array(
    z.object({
      objectName: z.string(),
      tableFqn: z.string(),
      alias: z.string(),
      rowFilterSql: z.string().optional(),
      columns: z.array(z.string()),
    }),
  ),
  joinPaths: z.array(resolvedJoinPathSchema),
  wherePredicates: z.array(z.string()),
  metricExpressions: z.array(z.object({ name: z.string(), sql: z.string(), unit: z.string() })),
})
export type ResolvedBindingSummary = z.infer<typeof resolvedBindingSummarySchema>

export const sqlValidationDiagnosticSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  code: z.enum([
    'SYNTAX_ERROR',
    'UNKNOWN_TABLE',
    'UNKNOWN_COLUMN',
    'MISSING_JOIN_CONDITION',
    'TYPE_MISMATCH',
    'ENUM_VALUE_WARNING',
    'PII_COLUMN_REFERENCED',
  ]),
  message: z.string(),
  suggestion: z.string().optional(),
})
export type SqlValidationDiagnostic = z.infer<typeof sqlValidationDiagnosticSchema>

export const sqlValidationResultSchema = z.object({
  valid: z.boolean(),
  astParsed: z.boolean(),
  referencedTables: z.array(z.string()),
  referencedColumns: z.array(z.string()),
  piiSafeSamplesChecked: z.array(
    z.object({
      tableFqn: z.string(),
      column: z.string(),
      sampleValues: z.array(z.string()),
      piiMasked: z.boolean(),
    }),
  ),
  diagnostics: z.array(sqlValidationDiagnosticSchema),
  readOnlyExecution: z
    .object({
      executed: z.boolean(),
      rowCount: z.number().int().nonnegative().optional(),
      previewRows: z.array(z.record(z.string(), z.unknown())).optional(),
      note: z.string(),
    })
    .optional(),
})
export type SqlValidationResult = z.infer<typeof sqlValidationResultSchema>

export const sandboxAgentTraceSchema = z.object({
  threadId: z.string(),
  runId: z.string(),
  toolCalls: z
    .array(
      z.object({
        id: z.string(),
        kind: z.enum(['tool', 'subagent', 'step']).default('tool'),
        name: z.string(),
        status: z.enum(['running', 'completed', 'error']).default('completed'),
        summary: z.string().default(''),
      }),
    )
    .default([]),
  assistantSummary: z.string().default(''),
  durationMs: z.number().nonnegative().nullable().default(null),
})
export type SandboxAgentTrace = z.infer<typeof sandboxAgentTraceSchema>

export const sandboxWorkflowStageIdSchema = z.enum([
  'queries',
  'semantic_fetch',
  'loop',
  'generate_sql',
  'security_guardrail',
  'sql_validation',
  'dry_run',
])
export type SandboxWorkflowStageId = z.infer<typeof sandboxWorkflowStageIdSchema>

export const sandboxStageStatusSchema = z.enum([
  'pending',
  'running',
  'completed',
  'warning',
  'retrying',
  'blocked',
  'failed',
  'skipped',
])
export type SandboxStageStatus = z.infer<typeof sandboxStageStatusSchema>

export const sandboxWorkflowStageSchema = z.object({
  id: sandboxWorkflowStageIdSchema,
  label: z.string(),
  status: sandboxStageStatusSchema,
  durationMs: z.number().nonnegative().default(0),
  summary: z.string().default(''),
  attempt: z.number().int().positive().default(1),
})
export type SandboxWorkflowStage = z.infer<typeof sandboxWorkflowStageSchema>

export const sandboxQueryAnalysisSchema = z.object({
  normalizedQuery: z.string(),
  intent: z.enum([
    'aggregation',
    'multi_hop_graph',
    'compliance_audit',
    'entity_lookup',
    'follow_up_refinement',
    'mutation_attempt',
    'clarification_needed',
  ]),
  extractedEntities: z.array(z.string()).default([]),
  extractedMetrics: z.array(z.string()).default([]),
  extractedFilters: z.array(z.string()).default([]),
  timeScope: z.string().nullable().default(null),
  followUpContext: z.string().nullable().default(null),
  complexity: z.enum(['low', 'medium', 'high']).default('medium'),
})
export type SandboxQueryAnalysis = z.infer<typeof sandboxQueryAnalysisSchema>

export const sandboxGuardrailRuleSchema = z.object({
  id: z.string(),
  category: z.enum([
    'read_only',
    'sql_injection',
    'pii_policy',
    'row_level_security',
    'cost_limit',
    'regulatory_policy',
  ]),
  ruleName: z.string(),
  status: z.enum(['passed', 'masked', 'warning', 'blocked']),
  detail: z.string(),
  affectedColumns: z.array(z.string()).default([]),
})
export type SandboxGuardrailRule = z.infer<typeof sandboxGuardrailRuleSchema>

export const sandboxSecurityGuardrailSchema = z.object({
  verdict: z.enum(['passed', 'masked', 'blocked']),
  riskScore: z.number().min(0).max(100).default(0),
  policyProfile: z.string().default('Enterprise Read-Only & PII Masking v2'),
  blockedReason: z.string().nullable().default(null),
  rewrittenSql: z.string().nullable().default(null),
  rules: z.array(sandboxGuardrailRuleSchema).default([]),
})
export type SandboxSecurityGuardrail = z.infer<typeof sandboxSecurityGuardrailSchema>

export const sandboxLoopIterationSchema = z.object({
  iteration: z.number().int().positive(),
  status: z.enum(['succeeded', 'retrying', 'blocked', 'failed']),
  plan: z.string(),
  candidateSql: z.string(),
  guardrailVerdict: z.enum(['passed', 'masked', 'blocked']),
  validationValid: z.boolean(),
  feedback: z.string().nullable().default(null),
  correctionApplied: z.string().nullable().default(null),
  durationMs: z.number().nonnegative().default(0),
})
export type SandboxLoopIteration = z.infer<typeof sandboxLoopIterationSchema>

export const sandboxDryRunSchema = z.object({
  status: z.enum([
    'executed',
    'skipped_guardrail',
    'skipped_validation',
    'skipped_clarification',
    'not_configured',
  ]),
  engine: z.string().default('PostgreSQL 16 (Read-Only Sandbox)'),
  executionTimeMs: z.number().nonnegative().default(0),
  estimatedCost: z.number().nonnegative().default(0),
  scannedRows: z.number().int().nonnegative().default(0),
  rowLimit: z.number().int().positive().default(100),
  returnedRows: z.number().int().nonnegative().default(0),
  explainSteps: z.array(z.string()).default([]),
  maskedColumns: z.array(z.string()).default([]),
  columns: z.array(z.string()).default([]),
  previewRows: z.array(z.record(z.string(), z.unknown())).default([]),
  note: z.string().default(''),
})
export type SandboxDryRun = z.infer<typeof sandboxDryRunSchema>

export const sandboxProcessLogEntrySchema = z.object({
  id: z.string(),
  stage: sandboxWorkflowStageIdSchema,
  iteration: z.number().int().positive().default(1),
  offsetMs: z.number().nonnegative(),
  status: z.enum(['info', 'running', 'success', 'warning', 'retry', 'blocked']),
  title: z.string(),
  detail: z.string().default(''),
})
export type SandboxProcessLogEntry = z.infer<typeof sandboxProcessLogEntrySchema>

export const sandboxClarificationSchema = z.object({
  reason: z.string(),
  questions: z.array(z.string()).default([]),
  suggestedReplies: z.array(z.string()).default([]),
})
export type SandboxClarification = z.infer<typeof sandboxClarificationSchema>

export const sandboxWorkflowTraceSchema = z.object({
  stages: z.array(sandboxWorkflowStageSchema),
  queryAnalysis: sandboxQueryAnalysisSchema,
  loopIterations: z.array(sandboxLoopIterationSchema),
  maxIterations: z.number().int().positive().default(3),
  sqlDialect: z.string().default('PostgreSQL'),
  securityGuardrail: sandboxSecurityGuardrailSchema,
  dryRun: sandboxDryRunSchema,
  processLogs: z.array(sandboxProcessLogEntrySchema).default([]),
  totalDurationMs: z.number().nonnegative().default(0),
  clarification: sandboxClarificationSchema.nullable().optional(),
  errorMessage: z.string().nullable().optional(),
})
export type SandboxWorkflowTrace = z.infer<typeof sandboxWorkflowTraceSchema>

export const sandboxTraceSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  sessionId: z.string().optional(),
  mode: sandboxModeSchema,
  question: z.string(),
  retrievalSource: z.string(),
  stage1Recalled: z.array(recalledElementSchema),
  stage2Bindings: resolvedBindingSummarySchema,
  stage3Sql: z.string(),
  stage3Generator: z.enum(['dataagent_nl2sql', 'deterministic_semantic']),
  stage4Validation: sqlValidationResultSchema,
  agentTrace: sandboxAgentTraceSchema.nullable().default(null),
  workflow: sandboxWorkflowTraceSchema.optional(),
  createdAt: z.string(),
})
export type SandboxTrace = z.infer<typeof sandboxTraceSchema>

export const sandboxSessionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  mode: sandboxModeSchema.default('draft'),
  versionId: z.string().nullable().default(null),
  versionLabel: z.string().default(''),
  description: z.string().default(''),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  traces: z.array(sandboxTraceSchema).default([]),
})
export type SandboxSession = z.infer<typeof sandboxSessionSchema>

export const createSandboxSessionInputSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().optional(),
  mode: sandboxModeSchema.default('draft'),
  versionId: z.string().nullable().optional(),
  versionLabel: z.string().trim().optional(),
})
export type CreateSandboxSessionInput = z.infer<typeof createSandboxSessionInputSchema>

export const sandboxStreamEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('run_started'),
    traceId: z.string(),
    sessionId: z.string().optional(),
    question: z.string(),
    mode: sandboxModeSchema,
    retrievalSource: z.string(),
  }),
  z.object({
    type: z.literal('stage_update'),
    stage: sandboxWorkflowStageSchema,
  }),
  z.object({
    type: z.literal('log_entry'),
    entry: sandboxProcessLogEntrySchema,
  }),
  z.object({
    type: z.literal('query_analyzed'),
    queryAnalysis: sandboxQueryAnalysisSchema,
  }),
  z.object({
    type: z.literal('semantic_fetched'),
    recalled: z.array(recalledElementSchema),
    bindings: resolvedBindingSummarySchema,
  }),
  z.object({
    type: z.literal('iteration_update'),
    iteration: sandboxLoopIterationSchema,
  }),
  z.object({
    type: z.literal('sql_generated'),
    sql: z.string(),
    dialect: z.string(),
    attempt: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('guardrail_evaluated'),
    guardrail: sandboxSecurityGuardrailSchema,
    attempt: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('sql_validated'),
    validation: sqlValidationResultSchema,
    attempt: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('dry_run_completed'),
    dryRun: sandboxDryRunSchema,
  }),
  z.object({
    type: z.literal('run_completed'),
    trace: sandboxTraceSchema,
  }),
  z.object({
    type: z.literal('error'),
    message: z.string(),
  }),
])
export type SandboxStreamEvent = z.infer<typeof sandboxStreamEventSchema>
