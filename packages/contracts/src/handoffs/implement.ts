import { z } from 'zod'
import { ChecksSchema, CriterionSchema, FINDING_REF, OpenQuestionRefSchema, ProofSchema } from '#contracts/handoff.ts'

export const IMPLEMENT_HANDOFF = {
  criteria: z
    .array(CriterionSchema)
    .describe('Every acceptance criterion of the ticket, with an empty `tests` for one not met.'),
  findingsFrom: z
    .string()
    .min(1)
    .nullable()
    .describe('The validation handoff the verdicts answer, or null when no validation sent the ticket back.'),
  verdicts: z
    .array(
      z.discriminatedUnion('verdict', [
        z.strictObject({ ...FINDING_REF, verdict: z.literal('fixed') }),
        z.strictObject({ ...FINDING_REF, verdict: z.literal('contested'), proof: ProofSchema }),
        z.strictObject({ ...FINDING_REF, verdict: z.literal('questioned'), question: OpenQuestionRefSchema }),
      ]),
    )
    .describe('One verdict per finding of `findingsFrom`.'),
  checks: ChecksSchema,
} satisfies z.ZodRawShape
