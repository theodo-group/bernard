import { describe, expect, it } from 'vitest'
import type { Subagent } from '#viewer/shared/api.ts'
import { type Finding, type ReviewHandoff, reviewerRows, reviewOf, reviewTotals } from './review-rows.ts'

const finding = (reviewer: string, { severity, line }: { severity: Finding['severity']; line: number }): Finding => ({
  reviewer,
  severity,
  category: 'standards',
  file: 'src/app.ts',
  line,
  rule: null,
  finding: `finding ${line}`,
  fix: 'Fix it.',
})

const subagent = (agent: string, status: Subagent['status']): Subagent => ({ agent, task: '', status, writes: [] })

describe('a code review that ended', () => {
  const handoff: ReviewHandoff = {
    bundle: 'tmp/factory/review/ticket-01.bundle.md',
    reviewers: [
      { reviewer: 'review-quality', files: 16, reviewed: 16 },
      { reviewer: 'review-security-bugs', files: 16, reviewed: 14 },
      { reviewer: 'review-tests', files: 16, reviewed: 0 },
    ],
    findings: [
      finding('review-quality', { severity: 'minor', line: 1 }),
      finding('review-security-bugs', { severity: 'blocking', line: 2 }),
      finding('review-security-bugs', { severity: 'nit', line: 3 }),
      finding('review-security-bugs', { severity: 'nit', line: 4 }),
    ],
    counts: { blocking: 1, major: 0, minor: 1, nit: 2 },
  }
  const rows = reviewerRows({
    handoff,
    subagents: [
      subagent('review-quality', 'completed'),
      subagent('review-security-bugs', 'completed'),
      subagent('review-tests', 'completed'),
    ],
  })

  it('counts each reviewer’s findings per severity, a reviewer that covered part of the files included', () => {
    expect(rows.map((row) => ('findings' in row ? Object.values(row.findings).map((f) => f.length) : []))).toEqual([
      [0, 0, 1, 0],
      [1, 0, 0, 2],
      [0, 0, 0, 0],
    ])
  })

  it('tells a reviewer that covered part of the files and one whose report was lost', () => {
    expect(rows.map((row) => ('coverage' in row ? row.coverage : row.progress))).toEqual([
      { status: 'full' },
      { status: 'partial', reviewed: 14, files: 16 },
      { status: 'lost' },
    ])
  })

  it('tells a reviewer the review never launched from one whose report was lost', () => {
    const stopped = reviewerRows({ handoff, subagents: [subagent('review-quality', 'completed')] })
    expect(stopped.map((row) => 'coverage' in row && row.coverage.status)).toEqual(['full', 'partial', 'skipped'])
  })

  it('reads the handoff the code-review step returns', () => {
    expect(reviewOf(handoff, [])?.handoff).toEqual(handoff)
  })

  it('totals the findings of every reviewer per severity', () => {
    expect(Object.values(reviewTotals(handoff)).map((findings) => findings.length)).toEqual([1, 0, 1, 2])
  })
})

it('shows each reviewer’s progress until the review hands off', () => {
  const review = reviewOf(undefined, [
    subagent('review-quality', 'completed'),
    subagent('Explore', 'completed'),
    subagent('review-tests', 'running'),
  ])
  expect(review && reviewerRows(review)).toEqual([
    { reviewer: 'review-quality', progress: 'completed' },
    { reviewer: 'review-tests', progress: 'running' },
  ])
})

it('takes for a code review neither a session that launched no reviewer nor a handoff of another step', () => {
  expect(reviewOf({ result: 'passed' }, [subagent('Explore', 'completed')])).toBeUndefined()
})

it('shows a reviewer launched twice once, in the order of the reviewers, with the progress of its latest launch', () => {
  const review = reviewOf(undefined, [
    subagent('review-tests', 'failed'),
    subagent('review-quality', 'running'),
    subagent('review-tests', 'running'),
  ])
  expect(review && reviewerRows(review)).toEqual([
    { reviewer: 'review-quality', progress: 'running' },
    { reviewer: 'review-tests', progress: 'running' },
  ])
})
