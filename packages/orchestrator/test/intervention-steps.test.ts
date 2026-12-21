import { OpenQuestionId } from '@bernard/contracts/ids'
import { fakeRecords, fakeRunner, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { at, oneTicket, settle, startRecorded, ticketAt, tickets, until } from './helpers.ts'

const auto = aLinearUpstream('plan')
const question = { id: OpenQuestionId.parse('currency'), question: 'Which currency?' }
const answers = new Map([[question.id, 'EUR']])

const eventsOf = (records: ReturnType<typeof fakeRecords>, record: string) =>
  records.lines(record).flatMap((line) => (line.kind === 'event' ? [line.event] : []))

async function deliveringTwoTickets(script: Record<string, Scripted[]>) {
  const records = fakeRecords()
  const { runner } = fakeRunner({ ...tickets([id.FIRST_TICKET, []], [id.SECOND_TICKET, []]), ...script })
  const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
  return { run, records }
}

describe('the step a human intervention on a ticket landed on', () => {
  it('records the failed step with a retry of the ticket', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ ...oneTicket, '01:validate': [new Error('died'), 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto, maxCrashes: 0 }), { runner, records })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'validate.failed' })

    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'retry' } })

    expect(eventsOf(records, id.FIRST_TICKET)).toEqual([{ type: 'retry', step: 'validate' }])
  })

  it('records the step whose questions a human answered', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ ...oneTicket, '01:validate': [{ openQuestions: [question] }, 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'validate.awaitingAnswers' })

    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'questions.answered', answers } })

    expect(eventsOf(records, id.FIRST_TICKET)).toEqual([
      { type: 'questions.answered', answers: { currency: 'EUR' }, step: 'validate' },
    ])
  })

  it('records the gate a human requested changes at', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ ...oneTicket, '01:implement': [{}, 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'human-review' })

    const event = { type: 'gate.changesRequested' as const, feedback: 'rename it' }
    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event })

    expect(eventsOf(records, id.FIRST_TICKET)).toEqual([{ ...event, step: 'human-review' }])
  })

  it('records no step with an approval, which is no intervention', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner(oneTicket)
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'human-review' })

    await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event: { type: 'pr.merged' } })

    expect(eventsOf(records, id.FIRST_TICKET)).toEqual([{ type: 'pr.merged' }])
  })
})

describe('the step a human intervention on the feature landed on', () => {
  it('records the upstream step whose questions a human answered', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ plan: [{ openQuestions: [question] }, 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await at(run.actor, 'plan.awaitingAnswers')

    await run.send({ type: 'questions.answered', answers })

    expect(eventsOf(records, 'feature')).toEqual([
      { type: 'questions.answered', answers: { currency: 'EUR' }, step: 'plan' },
    ])
  })

  it('records the upstream gate a human requested changes at', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ spec: [{}, 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: REVIEWED_UPSTREAM }), { runner, records })
    await at(run.actor, 'spec-review')

    await run.send({ type: 'gate.changesRequested', feedback: 'Split it.' })

    expect(eventsOf(records, 'feature')).toEqual([
      { type: 'gate.changesRequested', feedback: 'Split it.', step: 'spec-review' },
    ])
  })

  it('records each parked ticket’s own step with a feature block, and none for the feature, which delivers', async () => {
    const { run, records } = await deliveringTwoTickets({ '01:validate': ['hang'], '02:implement': ['hang'] })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await ticketAt(run.actor, { ticket: id.SECOND_TICKET, path: 'implement.running' })

    await run.send({ type: 'block', reason: 'freeze' })

    expect(eventsOf(records, 'feature')).toEqual([
      { type: 'block', reason: 'freeze', parked: [id.FIRST_TICKET, id.SECOND_TICKET] },
    ])
    expect(eventsOf(records, id.FIRST_TICKET)).toEqual([
      { type: 'block', reason: 'freeze', byFeature: true, step: 'validate' },
    ])
    expect(eventsOf(records, id.SECOND_TICKET)).toEqual([
      { type: 'block', reason: 'freeze', byFeature: true, step: 'implement' },
    ])
  })

  it('records the tickets step with a feature retry, and each revived ticket’s own step', async () => {
    const { run, records } = await deliveringTwoTickets({
      '01:validate': ['hang', 'hang'],
      '02:implement': ['hang', 'hang'],
    })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'validate.running' })
    await ticketAt(run.actor, { ticket: id.SECOND_TICKET, path: 'implement.running' })
    await run.send({ type: 'block', reason: 'freeze' })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'BLOCK' })
    await ticketAt(run.actor, { ticket: id.SECOND_TICKET, path: 'BLOCK' })
    await settle()

    await run.send({ type: 'retry' })
    await until(() => eventsOf(records, id.SECOND_TICKET).length === 2)

    expect(eventsOf(records, 'feature').at(-1)).toEqual({ type: 'retry', step: 'tickets' })
    expect(eventsOf(records, id.FIRST_TICKET).at(-1)).toEqual({ type: 'retry', step: 'validate' })
    expect(eventsOf(records, id.SECOND_TICKET).at(-1)).toEqual({ type: 'retry', step: 'implement' })
  })
})
