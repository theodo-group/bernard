import { DecisionId, TicketId } from '@bernard/contracts/ids'
import { literalGlob } from '@bernard/orchestrator/session/write-scope'
import { FeatureView } from '@bernard/orchestrator/status/feature-view'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { answerRefusal } from './answer-refusal.ts'

const FLAGS = ['-C', '/acme']
const RESTORED = TicketId.parse('04')

function answersOf(given: Record<string, string>): Record<DecisionId, string> {
  const answers: Record<DecisionId, string> = {}
  for (const [question, text] of Object.entries(given)) {
    answers[DecisionId.parse(question)] = text
  }
  return answers
}

const view = new FeatureView({
  feature: id.FEATURE,
  upstream: { state: 'done' },
  tickets: [
    {
      ticket: id.FIRST_TICKET,
      state: 'waiting',
      step: id.defaultStep('human-review'),
      on: 'human',
      accepts: ['gate.approved', 'pr.merged'],
    },
    {
      ticket: id.SECOND_TICKET,
      state: 'waiting',
      step: id.defaultStep('implement'),
      on: 'answers',
      decisions: [
        {
          id: DecisionId.parse('currency'),
          question: 'Which currency?',
          choice: 'EUR',
          why: 'The spec says so.',
          options: ['EUR', 'USD'],
        },
        {
          id: DecisionId.parse('rounding'),
          question: 'Which rounding?',
          choice: 'up',
          why: 'The spec says so.',
          options: ['up', 'down'],
        },
      ],
    },
    { ticket: id.THIRD_TICKET, state: 'waiting', step: id.defaultStep('validate'), on: 'retry', error: 'tests red' },
    {
      ticket: RESTORED,
      state: 'waiting',
      step: id.defaultStep('implement'),
      on: 'retry',
      error: 'wrote outside its write scope',
      restored: ['.github/ci.yml', 'src/routes/[id].tsx'],
    },
  ],
})

describe('checking a viewer’s answer against the records', () => {
  it('takes the retry, the allowance of restored paths and the answers the actor waits on', () => {
    expect(answerRefusal(view, { ticket: id.THIRD_TICKET, answer: { type: 'retry' }, flags: FLAGS })).toBeUndefined()
    expect(
      answerRefusal(view, {
        ticket: RESTORED,
        answer: { type: 'allow', paths: ['.github/ci.yml', literalGlob('src/routes/[id].tsx')] },
        flags: FLAGS,
      }),
    ).toBeUndefined()
    expect(
      answerRefusal(view, {
        ticket: id.SECOND_TICKET,
        answer: { type: 'decisions.answered', answers: answersOf({ currency: 'EUR', rounding: 'up' }) },
        flags: FLAGS,
      }),
    ).toBeUndefined()
    expect(
      answerRefusal(view, { ticket: id.FIRST_TICKET, answer: { type: 'gate.approved' }, flags: FLAGS }),
    ).toBeUndefined()
  })

  it('refuses an allowance of a path its step did not restore, naming it', () => {
    expect(
      answerRefusal(view, {
        ticket: RESTORED,
        answer: { type: 'allow', paths: ['.github/ci.yml', 'secrets.env'] },
        flags: FLAGS,
      }),
    ).toBe('ticket 04: its step restored no secrets.env')
    expect(
      answerRefusal(view, {
        ticket: id.THIRD_TICKET,
        answer: { type: 'allow', paths: ['.github/ci.yml'] },
        flags: FLAGS,
      }),
    ).toBe('ticket 03: its step restored no .github/ci.yml')
  })

  it('refuses with `bernard resume`’s refusal an answer the actor does not wait on', () => {
    expect(answerRefusal(view, { ticket: id.FIRST_TICKET, answer: { type: 'retry' }, flags: FLAGS })).toBe(
      [
        'ticket 01 waits for no retry: waiting on a human at human-review. Answer it with:',
        '  bernard resume invoices -C /acme -t 01 --approve',
        '  bernard resume invoices -C /acme -t 01 --merged',
      ].join('\n'),
    )
    expect(
      answerRefusal(view, {
        ticket: id.FIRST_TICKET,
        answer: { type: 'gate.changesRequested', feedback: 'Split the route' },
        flags: FLAGS,
      }),
    ).toMatch(/^the human-review gate of ticket 01 sends no change request back/)
    expect(
      answerRefusal(view, {
        ticket: id.SECOND_TICKET,
        answer: { type: 'decisions.answered', answers: answersOf({ currency: 'EUR' }) },
        flags: FLAGS,
      }),
    ).toMatch(/^ticket 02 leaves decisions unanswered: rounding/)
    expect(
      answerRefusal(view, {
        ticket: id.SECOND_TICKET,
        answer: { type: 'decisions.answered', answers: answersOf({ currency: 'EUR', vat: 'yes' }) },
        flags: FLAGS,
      }),
    ).toMatch(/^ticket 02 has no decision vat/)
  })
})
