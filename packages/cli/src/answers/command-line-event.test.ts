import { parseArgs } from 'node:util'
import { DecisionId, StepId, type TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import type { HumanAnswer } from '@bernard/viewer/shared/actions'
import { describe, expect, it } from 'vitest'
import {
  type CommandLineEvent,
  commandLineEvent,
  type EventValues,
  eventArgs,
  parseEvent,
} from './command-line-event.ts'

const answersOf = (answers: Record<string, string>) =>
  new Map(Object.entries(answers).map(([id, text]) => [DecisionId.parse(id), text]))

describe('reading the human event of a command line', () => {
  const none = { approve: false, merged: false, retry: false }

  it('sends nothing without an event flag', () => {
    expect(parseEvent('resume', none)).toBeUndefined()
    expect(parseEvent('run', none)).toBeUndefined()
  })

  it('sends each event flag as its event, to the ticket it names', () => {
    expect(parseEvent('resume', { ...none, approve: true })).toEqual({ event: { type: 'gate.approved' } })
    expect(parseEvent('resume', { ...none, retry: true, ticket: id.THIRD_TICKET })).toEqual({
      ticket: id.THIRD_TICKET,
      event: { type: 'retry' },
    })
    expect(parseEvent('resume', { ...none, 'request-changes': 'rename it' })).toEqual({
      event: { type: 'gate.changesRequested', feedback: 'rename it' },
    })
    expect(parseEvent('resume', { ...none, merged: true, ticket: id.FIRST_TICKET })).toEqual({
      ticket: id.FIRST_TICKET,
      event: { type: 'pr.merged' },
    })
  })

  it('sends --retry --from as a retry from that step of the ticket it names', () => {
    expect(parseEvent('resume', { ...none, retry: true, from: 'apply-review', ticket: id.THIRD_TICKET })).toEqual({
      ticket: id.THIRD_TICKET,
      event: { type: 'retry', from: StepId.parse('apply-review') },
    })
  })

  it('refuses --from without --ticket', () => {
    expect(() => parseEvent('resume', { ...none, retry: true, from: 'apply-review' })).toThrow('--from needs --ticket')
  })

  it('refuses --from without --retry, or with another event flag', () => {
    expect(() => parseEvent('resume', { ...none, from: 'apply-review', ticket: id.THIRD_TICKET })).toThrow(
      '--from belongs to --retry',
    )
    expect(() =>
      parseEvent('resume', { ...none, approve: true, from: 'apply-review', ticket: id.THIRD_TICKET }),
    ).toThrow('--from belongs to --retry')
  })

  it('refuses a --from that is no step id', () => {
    expect(() => parseEvent('resume', { ...none, retry: true, from: 'Apply Review', ticket: id.THIRD_TICKET })).toThrow(
      '--from takes a step: kebab-case',
    )
  })

  it('refuses --merged with another event flag', () => {
    expect(() => parseEvent('resume', { ...none, approve: true, merged: true })).toThrow(
      'one human event per call: --approve, --merged',
    )
  })

  it('refuses --merged on bernard run', () => {
    expect(() => parseEvent('run', { ...none, merged: true })).toThrow('--merged belongs to bernard resume')
  })

  it('sends --allow as an allowance of the ticket it names', () => {
    expect(parseEvent('resume', { ...none, allow: ['.github/**', 'a.yml'], ticket: id.THIRD_TICKET })).toEqual({
      ticket: id.THIRD_TICKET,
      event: { type: 'allow', paths: ['.github/**', 'a.yml'] },
    })
  })

  it('refuses --allow without --ticket', () => {
    expect(() => parseEvent('resume', { ...none, allow: ['a.yml'] })).toThrow('--allow needs --ticket')
  })

  it('refuses an --allow path outside the project', () => {
    expect(() => parseEvent('resume', { ...none, allow: ['../a'], ticket: id.THIRD_TICKET })).toThrow('relative path')
  })

  it('refuses --allow with another event flag', () => {
    expect(() => parseEvent('resume', { ...none, allow: ['a'], retry: true, ticket: id.THIRD_TICKET })).toThrow(
      'one human event per call: --retry, --allow',
    )
  })

  it('sends --keep as keeping every decision', () => {
    expect(parseEvent('resume', { ...none, keep: true, ticket: id.SECOND_TICKET })).toEqual({
      ticket: id.SECOND_TICKET,
      event: { type: 'decisions.confirmed' },
    })
  })

  it('splits each answer at its first =', () => {
    expect(parseEvent('resume', { ...none, answer: ['currency=EUR', 'formula=a=b'] })).toEqual({
      event: { type: 'decisions.answered', answers: answersOf({ currency: 'EUR', formula: 'a=b' }) },
    })
  })
})

describe('the command-line words of a human event', () => {
  it('words an allowance as one --allow=<path> per path, after the ticket', () => {
    expect(
      eventArgs({ ticket: id.THIRD_TICKET, event: { type: 'allow', paths: ['.github/ci.yml', 'docs/**'] } }),
    ).toEqual(['-t', id.THIRD_TICKET, '--allow=.github/ci.yml', '--allow=docs/**'])
  })

  it.each([
    { ticket: id.FIRST_TICKET, event: { type: 'gate.approved' } },
    { event: { type: 'pr.merged' } },
    { event: { type: 'retry' } },
    { ticket: id.THIRD_TICKET, event: { type: 'retry', from: StepId.parse('apply-review') } },
    { ticket: id.THIRD_TICKET, event: { type: 'allow', paths: ['.github/**', '-odd.yml'] } },
    { ticket: id.SECOND_TICKET, event: { type: 'gate.changesRequested', feedback: '- split it = in two' } },
    {
      ticket: id.THIRD_TICKET,
      event: { type: 'decisions.answered', answers: answersOf({ currency: '-EUR=€', vat: 'yes' }) },
    },
    { ticket: id.SECOND_TICKET, event: { type: 'decisions.confirmed' } },
  ] satisfies CommandLineEvent[])(
    'reads back as the event it sends, a value starting with a dash included: $event.type',
    (sent) => {
      const { values } = parseArgs({
        args: eventArgs(sent),
        options: {
          approve: { type: 'boolean', default: false },
          merged: { type: 'boolean', default: false },
          retry: { type: 'boolean', default: false },
          from: { type: 'string' },
          'request-changes': { type: 'string' },
          answer: { type: 'string', multiple: true },
          keep: { type: 'boolean', default: false },
          allow: { type: 'string', multiple: true },
          ticket: { type: 'string', short: 't' },
        },
      })
      expect(parseEvent('resume', values)).toEqual(sent)
    },
  )
})

describe('the event of a viewer’s action', () => {
  const cases: { flags: EventValues; ticket?: TicketId; answer: HumanAnswer }[] = [
    {
      flags: { approve: true, merged: false, retry: false, ticket: '01' },
      ticket: id.FIRST_TICKET,
      answer: { type: 'gate.approved' },
    },
    { flags: { approve: false, merged: true, retry: false }, answer: { type: 'pr.merged' } },
    { flags: { approve: false, merged: false, retry: true }, answer: { type: 'retry' } },
    {
      flags: { approve: false, merged: false, retry: false, allow: ['.github/**'], ticket: '01' },
      ticket: id.FIRST_TICKET,
      answer: { type: 'allow', paths: ['.github/**'] },
    },
    {
      flags: { approve: false, merged: false, retry: false, 'request-changes': 'Split the route', ticket: '02' },
      ticket: id.SECOND_TICKET,
      answer: { type: 'gate.changesRequested', feedback: 'Split the route' },
    },
    {
      flags: { approve: false, merged: false, retry: false, answer: ['currency=EUR', 'vat=yes'], ticket: '03' },
      ticket: id.THIRD_TICKET,
      answer: {
        type: 'decisions.answered',
        answers: { [DecisionId.parse('currency')]: 'EUR', [DecisionId.parse('vat')]: 'yes' },
      },
    },
    {
      flags: { approve: false, merged: false, retry: false, keep: true, ticket: '03' },
      ticket: id.THIRD_TICKET,
      answer: { type: 'decisions.confirmed' },
    },
  ]
  it.each(cases)('is the event bernard resume reads from its flags: $answer.type', ({ flags, ticket, answer }) => {
    expect(commandLineEvent(ticket, answer)).toEqual(parseEvent('resume', flags))
  })
})
