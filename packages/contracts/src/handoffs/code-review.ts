import { z } from 'zod'
import { ReviewFindingSchema } from './review.ts'

const REVIEWERS = ['review-quality', 'review-security-bugs', 'review-tests'] as const

export const CODE_REVIEW_HANDOFF = {
  bundle: z
    .string()
    .min(1)
    .optional()
    .describe('The review bundle the reviewers read; left out when the review stopped before it built one.'),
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
    .max(REVIEWERS.length)
    .refine(
      (reviewers) => reviewers.length === 0 || new Set(reviewers.map((r) => r.reviewer)).size === REVIEWERS.length,
      { message: 'each reviewer appears once, a lost one included' },
    )
    .describe('One entry per reviewer, a lost one included; empty when the review stopped before its reviewers.'),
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
