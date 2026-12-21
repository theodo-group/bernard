import { z } from 'zod'
import { ChecksSchema, CriterionSchema } from '#contracts/handoff.ts'

export const VALIDATE_HANDOFF = {
  checks: ChecksSchema,
  criteria: z
    .array(CriterionSchema.extend({ holds: z.boolean() }))
    .describe('Every acceptance criterion of the ticket.'),
  findings: z
    .array(
      z.strictObject({
        class: z.enum(['checks-red', 'acceptance-gap']),
        criterion: z.string().min(1).optional().describe('The criterion the finding breaks; absent for `checks-red`.'),
        file: z.string().min(1).optional(),
        line: z.int().min(1).optional(),
        finding: z.string().min(1).describe('Precise enough to act on alone.'),
        fix: z.string().min(1),
      }),
    )
    .describe('Every problem found. A later step cites a finding by its position here: the list is final.'),
} satisfies z.ZodRawShape
