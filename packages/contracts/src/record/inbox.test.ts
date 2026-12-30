import { describe, expect, it } from 'vitest'
import { InboxAnswerSchema } from './inbox.ts'

describe('an answer in the inbox', () => {
  it("parses a ticket's approval at its gate step", () => {
    const answer = { feature: 'payroll', ticket: '01', step: 'human-review', event: { type: 'gate.approved' } }
    expect(InboxAnswerSchema.parse(answer)).toEqual(answer)
  })

  it("parses the feature's own answer, with no ticket", () => {
    const answer = { feature: 'payroll', step: 'plan-review', event: { type: 'gate.approved' } }
    expect(InboxAnswerSchema.parse(answer)).toEqual(answer)
  })

  it('parses a change request with its feedback', () => {
    const answer = {
      feature: 'payroll',
      ticket: '01',
      step: 'human-review',
      event: { type: 'gate.changesRequested', feedback: 'Round the totals to the cent.' },
    }
    expect(InboxAnswerSchema.parse(answer)).toEqual(answer)
  })

  it('parses a merged pull request', () => {
    const answer = { feature: 'payroll', ticket: '02', step: 'merge-wait', event: { type: 'pr.merged' } }
    expect(InboxAnswerSchema.parse(answer)).toEqual(answer)
  })

  it('rejects a change request with no feedback', () => {
    const answer = { feature: 'payroll', step: 'human-review', event: { type: 'gate.changesRequested', feedback: '' } }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })

  it('parses a retry, of the parked step or from another one', () => {
    const answer = { feature: 'payroll', ticket: '01', step: 'code-review', event: { type: 'retry' } }
    const from = { ...answer, event: { type: 'retry', from: 'implement' } }
    expect(InboxAnswerSchema.parse(answer)).toEqual(answer)
    expect(InboxAnswerSchema.parse(from)).toEqual(from)
  })

  it('rejects an event the inbox does not take', () => {
    const answer = { feature: 'payroll', ticket: '01', step: 'implement', event: { type: 'fresh' } }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })

  it('rejects an answer that names no step', () => {
    const answer = { feature: 'payroll', ticket: '01', event: { type: 'gate.approved' } }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })

  it('rejects an approval that carries feedback', () => {
    const answer = {
      feature: 'payroll',
      ticket: '01',
      step: 'human-review',
      event: { type: 'gate.approved', feedback: 'Looks good.' },
    }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })

  it('rejects an answer with a field it does not know', () => {
    const answer = {
      feature: 'payroll',
      ticket: '01',
      step: 'human-review',
      event: { type: 'gate.approved' },
      by: 'alice',
    }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })
})
