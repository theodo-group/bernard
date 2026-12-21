import { StepId, TicketId } from '@bernard/contracts/ids'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { describe, expect, it } from 'vitest'
import { interventionsOf } from './interventions.ts'

const event = (recorded: Extract<RecordLine, { kind: 'event' }>['event'], at?: string): RecordLine => ({
  kind: 'event',
  event: recorded,
  ...(at !== undefined && { at }),
})

const T01 = TicketId.parse('01')
const T02 = TicketId.parse('02')
const STARTED = '2026-11-01T09:00:00.000Z'

describe('interventionsOf', () => {
  it('keeps the retries, allowances, blocks, answers and requested changes, with their ticket and date', () => {
    const records = {
      feature: [
        event({ type: 'questions.answered', answers: { q1: 'yes' } }, '2026-11-02T10:00:00.000Z'),
        event({ type: 'gate.approved' }),
      ],
      tickets: {
        [T01]: [
          event({ type: 'gate.changesRequested', feedback: 'rename it' }),
          event({ type: 'allow', paths: ['.github/x.yml'], by: 'Ada' }),
          event({ type: 'pr.merged' }),
        ],
        [T02]: [
          event({ type: 'block', reason: 'waits on the API' }),
          event({ type: 'retry', from: StepId.parse('implement') }),
        ],
      },
    }
    expect(interventionsOf(records, STARTED)).toEqual([
      { event: 'questions.answered', at: '2026-11-02T10:00:00.000Z' },
      { event: 'gate.changesRequested', ticket: T01, at: STARTED },
      { event: 'allow', ticket: T01, at: STARTED },
      { event: 'block', ticket: T02, at: STARTED },
      { event: 'retry', ticket: T02, at: STARTED },
    ])
  })

  it("counts a feature's block and the retry that revives it once, not once more per ticket they reach", () => {
    const records = {
      feature: [event({ type: 'block', reason: 'the spec changes' }), event({ type: 'retry' })],
      tickets: {
        [T01]: [event({ type: 'block', reason: 'the spec changes', byFeature: true }), event({ type: 'retry' })],
      },
    }
    expect(interventionsOf(records, STARTED)).toEqual([
      { event: 'block', at: STARTED },
      { event: 'retry', at: STARTED },
    ])
  })

  it('counts a retry of a ticket a human blocked on its own after the feature block was lifted', () => {
    const records = {
      feature: [],
      tickets: {
        [T01]: [
          event({ type: 'block', reason: 'the spec changes', byFeature: true }),
          event({ type: 'retry' }),
          event({ type: 'block', reason: 'flaky' }),
          event({ type: 'retry' }),
        ],
      },
    }
    expect(interventionsOf(records, STARTED)).toEqual([
      { event: 'block', ticket: T01, at: STARTED },
      { event: 'retry', ticket: T01, at: STARTED },
    ])
  })

  it('keeps the step each intervention landed on, and none for a record written before steps were', () => {
    const implement = StepId.parse('implement')
    const validate = StepId.parse('validate')
    const records = {
      feature: [event({ type: 'questions.answered', answers: { q1: 'yes' }, step: StepId.parse('plan') })],
      tickets: {
        [T01]: [
          event({ type: 'gate.changesRequested', feedback: 'rename it', step: validate }),
          event({ type: 'allow', paths: ['.github/x.yml'], by: 'Ada', step: implement }),
          event({ type: 'retry', from: StepId.parse('plan'), step: implement }),
          event({ type: 'block', reason: 'flaky' }),
        ],
      },
    }
    expect(interventionsOf(records, STARTED)).toEqual([
      { event: 'questions.answered', step: 'plan', at: STARTED },
      { event: 'gate.changesRequested', ticket: T01, step: 'validate', at: STARTED },
      { event: 'allow', ticket: T01, step: 'implement', at: STARTED },
      { event: 'retry', ticket: T01, step: 'implement', at: STARTED },
      { event: 'block', ticket: T01, at: STARTED },
    ])
  })

  it('counts no approval, merge, completed step or fresh start', () => {
    const records = {
      feature: [
        event({ type: 'gate.approved' }),
        event({ type: 'step.completed', outcome: { result: 'passed', openQuestions: [] } }),
      ],
      tickets: { [T01]: [event({ type: 'pr.merged' }), event({ type: 'fresh' })] },
    }
    expect(interventionsOf(records, STARTED)).toEqual([])
  })
})
