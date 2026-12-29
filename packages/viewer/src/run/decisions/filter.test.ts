import { describe, expect, it } from 'vitest'
import type { PlacedDecision } from './decisions.ts'
import { decisionStatuses, keptDecisions } from './filter.ts'

type RunDecision = PlacedDecision['decision']

const agent = (id: string, overrides: Partial<Extract<RunDecision, { kind: 'agent' }>> = {}): RunDecision => ({
  kind: 'agent',
  id,
  question: `${id}?`,
  choice: 'the default',
  why: 'It is simpler.',
  status: 'taken-alone',
  ...overrides,
})

const plan: PlacedDecision = { step: 'plan', attempt: 1, decision: agent('library') }
const gate: PlacedDecision = { step: 'plan-review', decision: { kind: 'auto-approval', detail: 'per the policy' } }
const currency: PlacedDecision = {
  ticket: '01',
  step: 'implement',
  attempt: 1,
  decision: agent('currency', { choice: 'EUR', answer: 'USD', status: 'changed', options: ['GBP'] }),
}
const retried: PlacedDecision = { ticket: '01', step: 'implement', attempt: 2, decision: agent('rounding') }
const other: PlacedDecision = {
  ticket: '02',
  step: 'implement',
  attempt: 1,
  decision: agent('scope', { status: 'awaiting' }),
}
const all = [plan, gate, currency, retried, other]

describe('filtering decisions', () => {
  it('counts the statuses found, what waits on a human first', () => {
    expect(decisionStatuses(all)).toEqual([
      { status: 'awaiting', count: 1 },
      { status: 'changed', count: 1 },
      { status: 'taken-alone', count: 2 },
      { status: 'auto-approval', count: 1 },
    ])
  })

  it('keeps a picked status no decision has, with a count of zero', () => {
    expect(decisionStatuses([plan], ['changed'])).toEqual([
      { status: 'changed', count: 0 },
      { status: 'taken-alone', count: 1 },
    ])
  })

  it.each([
    { by: 'the question', query: 'CURRENCY', kept: [currency] },
    { by: 'the human’s answer', query: 'usd', kept: [currency] },
    { by: 'the agent’s choice', query: 'eur', kept: [currency] },
    { by: 'another option', query: ' gbp ', kept: [currency] },
    { by: 'the reason', query: 'per the policy', kept: [gate] },
    { by: 'the ticket', query: 'ticket-02', kept: [other] },
    { by: 'the step and its attempt', query: 'implement #2', kept: [retried] },
    { by: 'the status shown, without its accent', query: 'changee', kept: [currency] },
    { by: 'words from several of its texts', query: 'usd implement', kept: [currency] },
    { by: 'nothing', query: 'zloty', kept: [] },
  ])('finds a decision by $by', ({ query, kept }) => {
    expect(keptDecisions(all, { query, statuses: [] })).toEqual(kept)
  })

  it('keeps any of the statuses picked, among what the text finds', () => {
    expect(keptDecisions(all, { query: '', statuses: ['changed', 'awaiting'] })).toEqual([currency, other])
    expect(keptDecisions(all, { query: 'scope', statuses: ['changed', 'awaiting'] })).toEqual([other])
  })
})
