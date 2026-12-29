import { describe, expect, it } from 'vitest'
import type { PlacedDecision } from './decisions.ts'
import { decisionScopes, decisionSections, inScope } from './scope.ts'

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
      { scope: 'feature/plan', count: 1 },
      { scope: 'feature/plan-review', count: 1 },
      { scope: 'ticket-01/implement', count: 2 },
      { scope: 'ticket-02/implement', count: 1 },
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
