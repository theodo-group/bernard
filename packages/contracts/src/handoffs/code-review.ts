import { z } from 'zod'
import { ReviewFindingSchema } from '#contracts/review.ts'

const REVIEWERS = ['review-quality', 'review-security-bugs', 'review-tests'] as const

export const CODE_REVIEW_HANDOFF = {
  bundle: z.string().min(1).describe('The review bundle the reviewers read.'),
  reviewers: z
    .array(
      z.strictObject({
        reviewer: z.enum(REVIEWERS),
        files: z
          .int()
          .min(0)
          .describe("The reviewable files, from the bundle's figures; the same for a lost reviewer."),
        reviewed: z.int().min(0).describe('The files it reviewed, from its report; 0 when its report was lost.'),
      }),
    )
    .length(REVIEWERS.length)
    .refine((reviewers) => new Set(reviewers.map((r) => r.reviewer)).size === reviewers.length, {
      message: 'each reviewer appears once, a lost one included',
    })
    .describe('One entry per reviewer, a lost one included.'),
  findings: z
    .array(ReviewFindingSchema.extend({ reviewer: z.string().min(1) }))
    .describe(
      'Every kept finding, nits included, exactly as its reviewer wrote it plus `reviewer`, sorted by file, then from most to least severe. A later step cites a finding by its position here.',
    ),
  counts: z
    .strictObject({
      blocking: z.int().min(0),
      major: z.int().min(0),
      minor: z.int().min(0),
      nit: z.int().min(0),
    })
    .describe('The severities of `findings`.'),
} satisfies z.ZodRawShape
