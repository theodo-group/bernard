import { describe, expect, it } from 'vitest'
import { HandoffName } from '#contracts/ids.ts'
import { checkAnswer } from '#contracts/step/answer.ts'

const answer = (reviewers: object[]) => ({
  outcome: { result: 'failed', failureClass: 'checks-red', error: 'pnpm test: 1 failing', decisions: [] },
  handoff: { reviewers, findings: [], counts: { blocking: 0, major: 0, minor: 0, nit: 0 } },
})

const check = (reviewers: object[]) =>
  checkAnswer({ handoff: HandoffName.parse('code-review'), overlay: {} }, answer(reviewers))

describe('the handoff of a code review', () => {
  it('holds no bundle and no reviewer when the review stopped before its reviewers', () => {
    expect(check([]).handoff).not.toHaveProperty('bundle')
  })

  it('refuses a review that launched only some of its reviewers', () => {
    expect(() => check([{ reviewer: 'review-tests', files: 1, reviewed: 1 }])).toThrow('each reviewer appears once')
  })
})
