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

  it('rejects an event that answers no gate', () => {
    const answer = { feature: 'payroll', ticket: '01', step: 'implement', event: { type: 'retry' } }
    expect(InboxAnswerSchema.safeParse(answer).success).toBe(false)
  })

  it('rejects an answer that names no gate step', () => {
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
