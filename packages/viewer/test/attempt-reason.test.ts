import { AttemptId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { type Attempt, reasonOf } from '#viewer/src/run/derive.ts'

const en = i18n.getFixedT('en')

const attempt = (outcome: NonNullable<Attempt['outcome']>): Attempt => ({
  run: 'run-1',
  id: AttemptId.parse('local/feature-spec-1'),
  step: 'spec',
  attempt: 1,
  where: 'local',
  startedAt: '2026-01-01T00:00:00.000Z',
  status: outcome.result,
  rejoined: false,
  outcome,
})

describe('the reason of an attempt', () => {
  it('is the failure class alone when the outcome has no error', () => {
    expect(reasonOf(attempt({ result: 'failed', failureClass: 'nothing-to-fix', decisions: [] }), en)).toBe(
      'nothing-to-fix',
    )
  })

  it('joins the failure class and the error', () => {
    expect(
      reasonOf(attempt({ result: 'failed', failureClass: 'checks-red', error: 'lint fails', decisions: [] }), en),
    ).toBe('checks-red : lint fails')
  })
})
