import { describe, expect, it } from 'vitest'
import { ReviewerReportSchema } from './review.ts'

const finding = {
  severity: 'major',
  category: 'architecture',
  file: 'src/orders/service.ts',
  line: 42,
  rule: null,
  finding: 'With an empty cart, the total is computed before the discount and the order is charged twice.',
  fix: 'Apply the discount before computing the total.',
} as const

describe('review contracts', () => {
  it('requires a coverage note when a reviewer did not cover every file', () => {
    const report = {
      schemaVersion: 1,
      reviewer: 'review-tests',
      coverage: { files: 3, reviewed: 2 },
      findings: [finding],
    }
    expect(ReviewerReportSchema.safeParse(report).success).toBe(false)
    expect(
      ReviewerReportSchema.safeParse({ ...report, coverage: { ...report.coverage, note: 'ran out of context' } })
        .success,
    ).toBe(true)
  })
})
