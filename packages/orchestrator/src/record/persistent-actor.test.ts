import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { idleRunner } from '#orchestrator/ports.ts'
import type { Decision } from '#orchestrator/status/answer.ts'
import type { RecordLine } from './layout.ts'
import { PersistentActor } from './persistent-actor.ts'
import { launch } from './record.ts'

const FIRST = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
const REVIEW = StepId.parse('review')

const result = (step: string, attempt = 1): RecordLine => ({
  kind: 'result',
  step: StepId.parse(step),
  attempt,
  outcome: { result: 'passed', decisions: [] },
})
const decision = (detail: string): Decision => ({ kind: 'auto-approval', step: REVIEW, detail })
const decided = (detail: string): RecordLine => ({ kind: 'decision', decision: decision(detail) })
const retry: RecordLine = { kind: 'event', event: { type: 'retry' } }
const landed: RecordLine = { kind: 'landed', ticket: id.FIRST_TICKET }
const tracked: RecordLine = { kind: 'tracked', ticket: id.FIRST_TICKET, trackerKey: 'ABC-1' }

function actorOn(...lines: RecordLine[]) {
  const written: RecordLine[] = []
  const actor = new PersistentActor(FIRST, {
    lines,
    snapshot: () => undefined,
    write: async (_actorId, line) => {
      written.push(line)
    },
  })
  return { actor, written }
}

async function isSettled(promise: Promise<void>) {
  let settled = false
  void promise.then(() => {
    settled = true
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  return settled
}

describe('where an actor stands and works', () => {
  function started() {
    const run = launch(
      { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, runner: idleRunner, append: async () => {} },
      { start: { name: 'bugfix', pipeline: aPipeline({ upstream: aLinearUpstream('plan') }) }, records: undefined },
    )
    run.machine.start()
    return run
  }

  it('is read from its machine, with the events it takes and its branches', () => {
    const run = started()
    const feature = run.actorOf(run.actorId)
    expect(feature.view).toMatchObject({ state: 'running', step: 'plan', attempt: 1 })
    expect(feature.step).toBe('plan')
    expect(feature.takes({ type: 'gate.approved' })).toBe(false)
    expect(feature.checkout()).toEqual({ actorId: run.actorId, branch: `feat/${id.FEATURE}`, baseBranch: 'main' })
    run.machine.stop()
  })

  it('is nowhere for a ticket the feature has not started, which takes no event', () => {
    const run = started()
    const ticket = run.actorOf(FIRST)
    expect([ticket.snapshot, ticket.view, ticket.step, ticket.checkout()]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(ticket.takes({ type: 'block', reason: 'wait' })).toBe(false)
    run.machine.stop()
  })
})

describe('an actor replaying its record', () => {
  it('has every line left to replay but the decisions, which its machine takes again itself', () => {
    const { actor } = actorOn(result('review'), decided('kept'), retry)
    expect(actor.pending).toEqual([result('review'), retry])
  })

  it('takes a line from anywhere in the record, leaves the others in order, and is live after the last one', () => {
    const lines = [result('validate'), result('review'), result('audit')] as const
    const { actor } = actorOn(...lines)

    actor.take(lines[1])
    expect(actor.pending).toEqual([lines[0], lines[2]])
    expect(actor.replaying).toBe(true)

    actor.take(lines[0])
    actor.take(lines[2])
    expect(actor.replaying).toBe(false)
  })

  it.each([
    ['a human event', retry],
    ['a landing', landed],
  ])('wakes every lane that waits for an event once %s is taken', async (_name, line) => {
    const { actor } = actorOn(line)
    const lanes = [actor.eventTaken(), actor.eventTaken()]
    actor.take(line)
    await expect(Promise.all(lanes)).resolves.toHaveLength(2)
  })

  it.each([
    ['a result', result('review')],
    ['a tracked ticket', tracked],
  ])('leaves the lanes that wait for an event asleep when %s is taken', async (_name, line) => {
    const { actor } = actorOn(line)
    const lane = actor.eventTaken()
    actor.take(line)
    expect(await isSettled(lane)).toBe(false)
  })
})

describe('the number of a line in the record', () => {
  it('counts the decisions, and stays the same once lines before it are taken', () => {
    const [first, second] = [result('validate'), result('review')]
    const { actor } = actorOn(first, decided('kept'), second)
    actor.take(first)
    expect(actor.lineNumber(second)).toBe(3)
  })

  it('is 0 for a line the record does not hold', () => {
    expect(actorOn(result('review')).actor.lineNumber(retry)).toBe(0)
  })

  it('is found for the result an attempt already replayed, not for one still to replay', () => {
    const [replayed, again] = [result('review'), result('review')]
    const { actor } = actorOn(retry, replayed, again)
    const attempt = { step: REVIEW, attempt: 1 }
    expect(actor.replayedResultLine(attempt)).toBeUndefined()

    actor.take(replayed)
    expect(actor.replayedResultLine(attempt)).toBe(2)
    expect(actor.replayedResultLine({ step: REVIEW, attempt: 2 })).toBeUndefined()
  })
})

describe('an actor writing its record', () => {
  it('writes a line only once the one before it is written, under its own id', async () => {
    const written: { actorId: ActorId; line: RecordLine }[] = []
    let release = () => {}
    const actor = new PersistentActor(FIRST, {
      lines: [],
      snapshot: () => undefined,
      write: (actorId, line) => {
        written.push({ actorId, line })
        return new Promise((resolve) => {
          release = resolve
        })
      },
    })

    void actor.logRecord(retry)
    void actor.logRecord(landed)
    const logged = actor.logged()
    expect(await isSettled(logged)).toBe(false)
    expect(written).toEqual([{ actorId: FIRST, line: retry }])

    release()
    expect(await isSettled(logged)).toBe(false)
    expect(written.map(({ line }) => line)).toEqual([retry, landed])

    release()
    expect(await isSettled(logged)).toBe(true)
  })

  it('writes a decision once, and none the record already holds', async () => {
    const { actor, written } = actorOn(decided('old'))
    actor.logDecisions([decision('old'), decision('new')])
    actor.logDecisions([decision('old'), decision('new')])
    await actor.logged()
    expect(written).toEqual([decided('new')])
  })

  it('settles until the write ends, even when it fails', async () => {
    const { actor } = actorOn()
    const write = actor.whileSettling(() => Promise.reject(new Error('disk full')))
    expect(actor.settling).toBe(true)
    await expect(write).rejects.toThrow('disk full')
    expect(actor.settling).toBe(false)
  })
})

describe('the steps an actor ran on the runner', () => {
  const lane = (step: string) =>
    aStepRequest({ ref: anAttemptRef({ step: StepId.parse(step) }), laneOf: StepId.parse('checks') })
  const plain = (step: string) => aStepRequest({ ref: anAttemptRef({ step: StepId.parse(step) }) })

  it('are told apart lane by lane', () => {
    const { actor } = actorOn()
    actor.goesLive(lane('review'))
    expect(actor.isLive(lane('review'))).toBe(true)
    expect(actor.isLive(lane('validate'))).toBe(false)
    expect(actor.isLive(plain('review'))).toBe(false)
  })

  it('are one for every plain step, as only one runs at a time', () => {
    const { actor } = actorOn()
    actor.goesLive(plain('implement'))
    expect(actor.isLive(plain('review'))).toBe(true)
    expect(actor.isLive(lane('review'))).toBe(false)
  })
})
