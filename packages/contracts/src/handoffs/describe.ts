import { z } from 'zod'
import { DEFAULT_HANDOFF } from '#contracts/handoff.ts'

const TicketDescriptionSchema = z.strictObject({
  kind: z.literal('ticket').describe("A ticket's own pull request: the request names a `ticket`."),
  title: z.string().min(1).describe("The ticket's own pull request title, one line."),
  body: z.string().min(1).describe("The ticket's own pull request description, in Markdown."),
})

const FeatureDescriptionSchema = z.strictObject({
  kind: z.literal('feature').describe("The feature's pull request: the request names no `ticket`."),
  featureTitle: z
    .string()
    .min(1)
    .describe(
      'The title of the feature pull request, one line: Conventional Commits, `<type>(<scope>): <subject>`. It only opens the pull request: a title a human edited stays.',
    ),
  featureSection: z
    .string()
    .min(1)
    .describe(
      "The feature pull request's description, in Markdown: a few lines. It is rewritten whole from this field on each run of the downstream's `ready-for-review`.",
    ),
  featureCloses: z
    .string()
    .min(1)
    .optional()
    .describe("The one line that closes the feature's issue when its pull request merges. Absent when there is none."),
})

const DescriptionSchema = z.discriminatedUnion('kind', [TicketDescriptionSchema, FeatureDescriptionSchema])
export type Description = z.infer<typeof DescriptionSchema>

export const DESCRIBE_HANDOFF = {
  ...DEFAULT_HANDOFF,
  description: DescriptionSchema.describe(
    'What the pull request says, by its `kind`: `ticket` for the pull request of a ticket, `feature` for the pull request of the feature.',
  ),
} satisfies z.ZodRawShape
