import { z } from 'zod'
import { ChecksSchema, FINDING_REF, OpenQuestionRefSchema, ProofSchema } from '#contracts/handoff.ts'
import { Severity } from '#contracts/review.ts'

const copied = <S extends z.ZodType>(severity: S) =>
  severity.describe("The finding's severity, copied from the review.")

export const APPLY_REVIEW_HANDOFF = {
  findingsFrom: z.string().min(1).describe('The review handoff the verdicts answer.'),
  verdicts: z
    .array(
      z.discriminatedUnion('verdict', [
        z.strictObject({ ...FINDING_REF, severity: copied(Severity), verdict: z.literal('fixed') }),
        z.strictObject({
          ...FINDING_REF,
          severity: copied(Severity),
          verdict: z.literal('contested'),
          proof: ProofSchema,
        }),
        z.strictObject({
          ...FINDING_REF,
          severity: copied(Severity.extract(['minor', 'nit'])),
          verdict: z.literal('deferred'),
        }),
        z.strictObject({
          ...FINDING_REF,
          severity: copied(Severity),
          verdict: z.literal('questioned'),
          question: OpenQuestionRefSchema,
        }),
      ]),
    )
    .describe('One verdict per finding of `findingsFrom`, nits included.'),
  checks: ChecksSchema,
} satisfies z.ZodRawShape
