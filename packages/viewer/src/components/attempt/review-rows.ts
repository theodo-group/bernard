import { CODE_REVIEW_HANDOFF } from '@bernard/contracts/handoffs/code-review'
import type { Severity } from '@bernard/contracts/handoffs/review'
import { z } from 'zod'
import type { Subagent } from '#viewer/shared/api.ts'

const ReviewHandoff = z.object(CODE_REVIEW_HANDOFF)
const REVIEWERS = CODE_REVIEW_HANDOFF.reviewers.element.shape.reviewer.options
export type ReviewHandoff = z.infer<typeof ReviewHandoff>
export type Finding = ReviewHandoff['findings'][number]

export const SPECIALITY = {
  'review-quality': 'attempt.review.specialities.quality',
  'review-security-bugs': 'attempt.review.specialities.securityBugs',
  'review-tests': 'attempt.review.specialities.tests',
} as const satisfies Record<(typeof REVIEWERS)[number], string>

const isReviewer = (agent: string) => REVIEWERS.some((reviewer) => reviewer === agent)

export interface Review {
  handoff: ReviewHandoff | undefined
  subagents: Subagent[]
}

export function reviewOf(handoff: Record<string, unknown> | undefined, subagents: Subagent[]): Review | undefined {
  const parsed = ReviewHandoff.safeParse(handoff)
  if (parsed.success) {
    return { handoff: parsed.data, subagents }
  }
  return subagents.some((subagent) => isReviewer(subagent.agent)) ? { handoff: undefined, subagents } : undefined
}

type Coverage =
  | { status: 'full' }
  | { status: 'partial'; reviewed: number; files: number }
  | { status: 'lost' }
  | { status: 'skipped' }

export type ReviewerRow =
  | { reviewer: string; findings: Record<Severity, Finding[]>; coverage: Coverage }
  | { reviewer: string; progress: Subagent['status'] }

const bySeverity = (findings: Finding[]): Record<Severity, Finding[]> => ({
  blocking: findings.filter((finding) => finding.severity === 'blocking'),
  major: findings.filter((finding) => finding.severity === 'major'),
  minor: findings.filter((finding) => finding.severity === 'minor'),
  nit: findings.filter((finding) => finding.severity === 'nit'),
})

const coverageOf = (
  { reviewer, files, reviewed }: ReviewHandoff['reviewers'][number],
  subagents: Subagent[],
): Coverage => {
  if (reviewed === 0) {
    return subagents.some((subagent) => subagent.agent === reviewer) ? { status: 'lost' } : { status: 'skipped' }
  }
  return reviewed < files ? { status: 'partial', reviewed, files } : { status: 'full' }
}

export function reviewerRows({ handoff, subagents }: Review): ReviewerRow[] {
  if (handoff === undefined) {
    const latest = new Map(
      subagents.filter((subagent) => isReviewer(subagent.agent)).map((subagent) => [subagent.agent, subagent.status]),
    )
    return [...latest].map(([reviewer, progress]) => ({ reviewer, progress }))
  }
  return handoff.reviewers.map((coverage) => ({
    reviewer: coverage.reviewer,
    findings: bySeverity(handoff.findings.filter((finding) => finding.reviewer === coverage.reviewer)),
    coverage: coverageOf(coverage, subagents),
  }))
}

export const reviewTotals = (handoff: ReviewHandoff) => bySeverity(handoff.findings)
