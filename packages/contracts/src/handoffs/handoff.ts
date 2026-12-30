import { z } from 'zod'
import { DecisionId, TicketId } from '#contracts/ids.ts'

export const AgentDecisionSchema = z.strictObject({
  id: DecisionId,
  question: z.string().min(1),
  choice: z.string().min(1).describe('What you chose: always one, the best you see.'),
  why: z.string().min(1),
  options: z.array(z.string().min(1)).optional().describe('The other choices you considered.'),
})
export type AgentDecision = z.infer<typeof AgentDecisionSchema>

export const OutcomeSchema = z.strictObject({
  result: z.enum(['passed', 'failed', 'blocked']),
  failureClass: z.string().min(1).optional(),
  error: z
    .string()
    .min(1)
    .optional()
    .describe(
      'One line per problem, at most 120 characters each, for a human to skim: `<file>:<line>: <what breaks>`. No paragraph: the reasoning goes in the handoff.',
    ),
  decisions: z
    .array(AgentDecisionSchema)
    .describe(
      'Every decision you took that the request and the documents did not settle, with your choice and why, or an empty list.',
    ),
  tickets: z
    .array(
      z.strictObject({
        id: TicketId.describe("The ticket's number, the `NN` its file starts with."),
        title: z.string().min(1).describe("The ticket's title, its file's heading without its number."),
        dependsOn: z
          .array(TicketId)
          .describe(
            'The `id` of every ticket whose code it builds on, shows or documents, or whose report it reads: it starts once they are all delivered. A ticket whose code others need ends on `merge`; a dependent of a ticket that ends on `report` reads its report, not its code.',
          ),
        graph: z
          .string()
          .min(1)
          .optional()
          .describe('The ticket graph it goes through, when the project declares several.'),
        trackerKey: z
          .string()
          .min(1)
          .optional()
          .describe(
            'The key of the tracker issue the team created for the ticket, such as `DATA-14`. Left out when there is none.',
          ),
      }),
    )
    .optional()
    .describe('Returned by the `tickets` step: one entry per ticket file it wrote.'),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+){0,4}$/)
    .optional()
    .describe("Returned by a feature's first step: a short kebab-case name of the feature, for its branch."),
})

export const DEFAULT_HANDOFF = {
  summary: z.string().min(1).describe('What the step did, for the next steps to read.'),
} satisfies z.ZodRawShape

export const ChecksSchema = z.strictObject({ command: z.string().min(1), green: z.boolean() })

export const CriterionSchema = z.strictObject({
  criterion: z.string().min(1),
  tests: z.array(z.string().min(1)).describe('The tests that prove it.'),
})

export const FINDING_REF = {
  finding: z.int().min(0).describe("The finding's position in the `findings` of the handoff `findingsFrom` names."),
} satisfies z.ZodRawShape

export const ProofSchema = z
  .string()
  .min(1)
  .describe(
    'A `path § section` citation in the ticket, the plan, an ADR or a standard, or a concrete scenario with its inputs and the right result.',
  )

export const DecisionRefSchema = DecisionId.describe('The `id` of the decision the step logged in `decisions`.')

// Draft 7: Claude Code's `--json-schema` rejects the 2020-12 meta-schema Zod targets by default.
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: 'draft-7' })
}
