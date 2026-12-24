import { z } from 'zod'
import { ontologyProposalBatchSchema } from './proposals.js'

export const CUSTOM_OPTION_ID = '__custom__'
export const CUSTOM_OPTION_LABEL = 'Other: Custom specification'

export const copilotContextSourceSchema = z.enum(['ekb'])
export type CopilotContextSource = z.infer<typeof copilotContextSourceSchema>

export const EKB_MENTION_SOURCE = {
  id: 'ekb' as const,
  label: 'EKB',
  name: 'Enterprise Knowledge Base',
  description: 'Search enterprise docs, policies & domain definitions to ground ontology modeling',
}

export function hasEkbReference(input: {
  message?: string
  sources?: readonly CopilotContextSource[]
}): boolean {
  if (input.sources?.includes('ekb')) return true
  if (!input.message) return false
  return /(?:^|[\s(])@ekb\b/i.test(input.message)
}

export const questionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().default(''),
  recommended: z.boolean().default(false),
  isCustom: z.boolean().default(false),
})
export type QuestionOption = z.infer<typeof questionOptionSchema>

export const multipleChoiceQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  multiSelect: z.boolean().default(false),
  category: z
    .enum(['disambiguation', 'cluster_selection', 'binding', 'rule'])
    .default('disambiguation'),
  options: z.array(questionOptionSchema).min(1),
  answered: z.boolean().default(false),
  selectedOptionIds: z.array(z.string()).default([]),
  customText: z.string().default(''),
})
export type MultipleChoiceQuestion = z.infer<typeof multipleChoiceQuestionSchema>

export const tableClusterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  tableFqns: z.array(z.string()),
  drafted: z.boolean().default(false),
})
export type TableCluster = z.infer<typeof tableClusterSchema>

export const copilotToolEventSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['tool', 'subagent', 'step']).default('tool'),
  name: z.string().min(1),
  status: z.enum(['running', 'completed', 'error']).default('completed'),
  summary: z.string().default(''),
})
export type CopilotToolEvent = z.infer<typeof copilotToolEventSchema>

export const copilotMessageSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  createdAt: z.string(),
  questions: z.array(multipleChoiceQuestionSchema).default([]),
  proposalBatchId: z.string().nullable().default(null),
  toolEvents: z.array(copilotToolEventSchema).default([]),
  sources: z.array(copilotContextSourceSchema).optional(),
})
export type CopilotMessage = z.infer<typeof copilotMessageSchema>

export const copilotSessionSchema = z.object({
  workspaceId: z.string(),
  messages: z.array(copilotMessageSchema).default([]),
  clusters: z.array(tableClusterSchema).default([]),
  updatedAt: z.string(),
})
export type CopilotSession = z.infer<typeof copilotSessionSchema>

export const copilotAnswerInputSchema = z.object({
  questionId: z.string().min(1),
  selectedOptionIds: z.array(z.string()),
  customText: z.string().default(''),
})
export type CopilotAnswerInput = z.infer<typeof copilotAnswerInputSchema>

export const copilotTurnInputSchema = z.object({
  message: z.string().optional(),
  answers: z.array(copilotAnswerInputSchema).optional(),
  triggerInitialDraft: z.boolean().optional(),
  sources: z.array(copilotContextSourceSchema).optional(),
})
export type CopilotTurnInput = z.infer<typeof copilotTurnInputSchema>

export const copilotTurnResponseSchema = z.object({
  session: copilotSessionSchema,
  proposal: ontologyProposalBatchSchema.nullable(),
  clustered: z.boolean().default(false),
})
export type CopilotTurnResponse = z.infer<typeof copilotTurnResponseSchema>

export const copilotStreamEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('run_started'),
    threadId: z.string(),
    runId: z.string(),
  }),
  z.object({
    type: z.literal('text_delta'),
    delta: z.string(),
  }),
  z.object({
    type: z.literal('reasoning_delta'),
    delta: z.string(),
  }),
  z.object({
    type: z.literal('tool_start'),
    id: z.string(),
    name: z.string(),
  }),
  z.object({
    type: z.literal('tool_progress'),
    id: z.string(),
    name: z.string(),
    summary: z.string(),
  }),
  z.object({
    type: z.literal('tool_result'),
    id: z.string(),
    name: z.string(),
    status: z.enum(['completed', 'error']).default('completed'),
    summary: z.string().default(''),
  }),
  z.object({
    type: z.literal('subagent_start'),
    id: z.string(),
    name: z.string(),
  }),
  z.object({
    type: z.literal('subagent_finish'),
    id: z.string(),
    name: z.string(),
    status: z.enum(['completed', 'error']).default('completed'),
    summary: z.string().default(''),
  }),
  z.object({
    type: z.literal('turn_completed'),
    response: copilotTurnResponseSchema,
  }),
  z.object({
    type: z.literal('error'),
    code: z.string().default('INTERNAL_ERROR'),
    message: z.string(),
  }),
])
export type CopilotStreamEvent = z.infer<typeof copilotStreamEventSchema>

/**
 * Guarantees every Multiple-Choice Question Card ends with the custom free-text option `Other: Custom specification`.
 */
export function ensureCustomOption(q: MultipleChoiceQuestion): MultipleChoiceQuestion {
  const nonCustom = q.options.filter(
    (opt) => !opt.isCustom && opt.id !== CUSTOM_OPTION_ID && opt.label !== CUSTOM_OPTION_LABEL,
  )
  return {
    ...q,
    options: [
      ...nonCustom,
      {
        id: CUSTOM_OPTION_ID,
        label: CUSTOM_OPTION_LABEL,
        description: 'Enter custom business semantics or binding rules',
        recommended: false,
        isCustom: true,
      },
    ],
  }
}
