import { z } from 'zod'
import { DEFAULT_HANDOFF } from '#contracts/handoff.ts'

export const HYGIENE_HANDOFF = {
  ...DEFAULT_HANDOFF,
  read: z
    .array(z.string().min(1))
    .describe(
      'The files of your list you read from their first line to their last, by their path in the list. A file you only searched is not one of them: left out, it comes back in the next scan.',
    ),
  skipped: z
    .array(z.string().min(1))
    .describe(
      'Globs of the files of your list nobody maintains by hand, such as generated code. A file they match does not come back until it changes.',
    ),
  findings: z
    .array(
      z.strictObject({
        file: z.string().min(1).describe('The file to change.'),
        problem: z.string().min(1).describe('What is wrong, with the line or the name it is at.'),
        fix: z.string().min(1).describe('The change to make, and the other files it needs to change.'),
      }),
    )
    .describe('What is worth a change, the most useful first, or an empty list.'),
} satisfies z.ZodRawShape

export const HygieneHandoffSchema = z.strictObject(HYGIENE_HANDOFF)
