import { describe, expect, it } from 'vitest'
import type { PlacedDecision } from './decisions.ts'
import { decisionScopes, decisionSections, decisionStatuses, inScope, keptDecisions } from './filter.ts'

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

describe('the scope of decisions', () => {
  it('counts the decisions of each step, a ticket’s apart from another’s, in the run’s order', () => {
    expect(decisionScopes(all)).toEqual([
      { key: 'feature/plan', count: 1 },
      { key: 'feature/plan-review', count: 1 },
      { key: 'ticket-01/implement', count: 2 },
      { key: 'ticket-02/implement', count: 1 },
    ])
  })

  it('keeps every attempt of the step asked for, and every decision when none is', () => {
    expect(inScope(all, 'ticket-01/implement')).toEqual([currency, retried])
    expect(inScope(all, 'feature/implement')).toEqual([])
    expect(inScope(all, undefined)).toEqual(all)
  })
})

describe('the sections of decisions', () => {
  it('puts the decisions of an attempt together, apart from the step’s next attempt', () => {
    const second: PlacedDecision = { ...currency, decision: agent('vat') }
    expect(decisionSections([currency, retried, second]).map(({ decisions }) => decisions)).toEqual([
      [currency, second],
      [retried],
    ])
  })
})

describe('filtering decisions', () => {
  it('counts the statuses found, what waits on a human first', () => {
    expect(decisionStatuses(all)).toEqual([
      { key: 'awaiting', count: 1 },
      { key: 'changed', count: 1 },
      { key: 'taken-alone', count: 2 },
      { key: 'auto-approval', count: 1 },
    ])
  })

  it.each([
    { by: 'the question', query: 'CURRENCY', kept: [currency] },
    { by: 'the human’s answer', query: 'usd', kept: [currency] },
    { by: 'the agent’s choice', query: 'eur', kept: [currency] },
    { by: 'another option', query: ' gbp ', kept: [currency] },
    { by: 'the reason', query: 'per the policy', kept: [gate] },
    { by: 'nothing', query: 'zloty', kept: [] },
  ])('finds a decision by $by', ({ query, kept }) => {
    expect(keptDecisions(all, { query, kinds: [] })).toEqual(kept)
  })

  it('keeps any of the statuses picked, among what the text finds', () => {
    expect(keptDecisions(all, { query: '', kinds: ['changed', 'awaiting'] })).toEqual([currency, other])
    expect(keptDecisions(all, { query: 'scope', kinds: ['changed', 'awaiting'] })).toEqual([other])
  })
})
