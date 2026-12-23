import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { InboxAnswer } from '@bernard/contracts/record/inbox'
import { StateName } from '@bernard/contracts/step/step'
import { startFeature } from '@bernard/orchestrator/record/record'
import { featureView } from '@bernard/orchestrator/status/status'
import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, vi } from 'vitest'
import type { SentEvent } from '#cli/session/pulse.ts'
import type { Inbox } from './inbox.ts'
import { type Drain, drainInbox } from './inbox-drain.ts'
import { stepWaitingOn } from './waits.ts'

const humanReview = StateName.parse('human-review')

const approval: InboxAnswer = {
  feature: id.FEATURE,
  ticket: id.FIRST_TICKET,
  step: humanReview,
  event: { type: 'gate.approved' },
}

async function atItsGate() {
  const { runner } = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }] })
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'bugfix',
    pipeline: aPipeline({ upstream: aLinearUpstream('plan') }),
    runner,
    append: fakeRecords().append,
  })
  run.actor.start()
  await vi.waitFor(() => {
    expect(stepWaitingOn(featureView(id.FEATURE, run.actor.getSnapshot()), approval)).toBe(humanReview)
  })
  return run
}

const retry: InboxAnswer = {
  feature: id.FEATURE,
  ticket: id.FIRST_TICKET,
  step: StateName.parse('implement'),
  event: { type: 'retry' },
}

async function parkedAtImplement() {
  const { runner } = fakeRunner({
    tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }],
    implement: [{ result: 'blocked', error: 'no database' }],
  })
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'bugfix',
    pipeline: aPipeline({ upstream: aLinearUpstream('plan') }),
    runner,
    append: fakeRecords().append,
  })
  run.actor.start()
  await vi.waitFor(() => {
    expect(stepWaitingOn(featureView(id.FEATURE, run.actor.getSnapshot()), retry)).toBe('implement')
  })
  return run
}

async function atItsUpstreamGate() {
  const { runner } = fakeRunner({ tickets: [{ tickets: [] }] })
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'bugfix',
    pipeline: aPipeline({
      upstream: {
        start: 'plan',
        steps: {
          plan: { prompt: 'Do the step.', onPass: 'spec' },
          spec: { gate: true, onPass: 'tickets' },
          tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
        },
      },
    }),
    runner,
    append: fakeRecords().append,
  })
  run.actor.start()
  await vi.waitFor(() => {
    expect(stepWaitingOn(featureView(id.FEATURE, run.actor.getSnapshot()), { event: approval.event })).toBe('spec')
  })
  return run
}

function draining(
  featureRun: Drain['featureRun'],
  { answers, taking = [] }: { answers: Record<string, string>; taking?: string[] },
) {
  const folder = join(tempFolder('inbox-'), id.FEATURE)
  mkdirSync(folder)
  for (const [name, text] of Object.entries(answers)) {
    writeFileSync(join(folder, name), text)
  }
  const inbox: Inbox = { folder, taking: new Set(taking.map((name) => join(folder, name))) }
  const sent: SentEvent[] = []
  const warned: string[] = []
  const drain: Drain = {
    featureRun,
    feature: id.FEATURE,
    inbox,
    warn: (line) => warned.push(line),
    send: (event) => sent.push(event),
  }
  const left = () => readdirSync(folder)
  return { drain, inbox, sent, warned, left }
}

const ANSWER = '1765000000100-aaaa.json'

describe("draining a feature's inbox", () => {
  it('sends an answer to the ticket waiting at its gate, and deletes it once sent', async () => {
    const run = await atItsGate()
    const { drain, inbox, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(approval) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(sent).toMatchObject([{ actorId: { ticket: id.FIRST_TICKET }, event: { type: 'gate.approved' } }])
    expect(left()).toEqual([ANSWER])

    await sent[0]?.afterSend?.()
    expect(left()).toEqual([])
    expect(inbox.taking.size).toBe(0)
    expect(warned).toEqual([])
  })

  it("sends an answer to the feature's own gate with no ticket, and deletes it once sent", async () => {
    const run = await atItsUpstreamGate()
    const { ticket: _, ...feature } = approval
    const { drain, sent, left } = draining(run, {
      answers: { [ANSWER]: JSON.stringify({ ...feature, step: 'spec' }) },
    })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]).not.toHaveProperty('ticket')
    expect(sent[0]?.event).toEqual({ type: 'gate.approved' })

    await sent[0]?.afterSend?.()
    expect(left()).toEqual([])
  })

  it('sends a retry to a parked ticket, and deletes it once sent', async () => {
    const run = await parkedAtImplement()
    const { drain, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(retry) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(sent).toMatchObject([{ actorId: { ticket: id.FIRST_TICKET }, event: { type: 'retry' } }])

    await sent[0]?.afterSend?.()
    expect(left()).toEqual([])
    expect(warned).toEqual([])
  })

  it('drops a retry of a ticket that is no longer parked, saying why', async () => {
    const run = await atItsGate()
    const { drain, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(retry) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([])
    expect(warned).toEqual(['answer 1765000000100-aaaa dropped: ticket 01 no longer waits for a retry of implement'])
  })

  it('drops a retry from a step the graph cannot enter, saying why', async () => {
    const run = await parkedAtImplement()
    const elsewhere = { ...retry, event: { type: 'retry', from: 'nowhere' } }
    const { drain, sent, warned } = draining(run, { answers: { [ANSWER]: JSON.stringify(elsewhere) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(warned).toEqual(['answer 1765000000100-aaaa dropped: ticket 01 cannot retry implement from nowhere'])
  })

  it('takes one answer per tick, the oldest', async () => {
    const run = await atItsGate()
    const merged = { ...approval, event: { type: 'pr.merged' } }
    const { drain, sent, left } = draining(run, {
      answers: { '1765000000200-bbbb.json': JSON.stringify(approval), [ANSWER]: JSON.stringify(merged) },
    })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(sent).toMatchObject([{ event: { type: 'pr.merged' } }])
    expect(left()).toEqual([ANSWER, '1765000000200-bbbb.json'])
  })

  it('takes no answer again while one is being sent', async () => {
    const run = await atItsGate()
    const { drain, sent } = draining(run, { answers: { [ANSWER]: JSON.stringify(approval) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toHaveLength(1)
  })

  it('drops an answer its gate does not take, saying why', async () => {
    const run = await atItsGate()
    const changes = { ...approval, event: { type: 'gate.changesRequested', feedback: 'Round the totals.' } }
    const { drain, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(changes) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([])
    expect(warned).toEqual([
      'answer 1765000000100-aaaa dropped: the human-review gate of ticket 01 takes no gate.changesRequested',
    ])
  })

  it('drops an answer to a gate step the ticket does not wait at, saying why', async () => {
    const run = await atItsGate()
    const elsewhere = { ...approval, step: 'merge-wait' }
    const { drain, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(elsewhere) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([])
    expect(warned).toEqual(['answer 1765000000100-aaaa dropped: ticket 01 no longer waits at its merge-wait gate'])
  })

  it('drops an answer to a ticket the feature does not have, saying why', async () => {
    const run = await atItsGate()
    const unknown = { ...approval, ticket: '09' }
    const { drain, sent, warned, left } = draining(run, { answers: { [ANSWER]: JSON.stringify(unknown) } })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([])
    expect(warned).toEqual(['answer 1765000000100-aaaa dropped: feature invoices has no ticket 09'])
  })

  it('drops a malformed answer, saying why, and takes the next one', async () => {
    const run = await atItsGate()
    const { drain, sent, warned, left } = draining(run, {
      answers: { [ANSWER]: '{"feature":', '1765000000200-bbbb.json': JSON.stringify(approval) },
    })

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(true)
    expect(sent).toMatchObject([{ actorId: { ticket: id.FIRST_TICKET }, event: { type: 'gate.approved' } }])
    expect(left()).toEqual(['1765000000200-bbbb.json'])
    expect(warned).toHaveLength(1)
    expect(warned[0]).toMatch(/^answer 1765000000100-aaaa dropped: .*1765000000100-aaaa\.json is not JSON/)
  })

  it('takes no answer while a record is still replayed', async () => {
    const run = await atItsGate()
    const { drain, sent, left } = draining(
      { ...run, replaying: () => [id.FIRST_TICKET] },
      { answers: { [ANSWER]: JSON.stringify(approval) } },
    )

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([ANSWER])
  })

  it('takes no answer while a record settles', async () => {
    const run = await atItsGate()
    const { drain, sent, left } = draining(
      { ...run, settling: () => [id.FIRST_TICKET] },
      { answers: { [ANSWER]: JSON.stringify(approval) } },
    )

    expect(drainInbox(drain, run.actor.getSnapshot())).toBe(false)
    expect(sent).toEqual([])
    expect(left()).toEqual([ANSWER])
  })
})
