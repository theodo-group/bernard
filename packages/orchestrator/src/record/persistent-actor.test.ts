import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, anOutcome, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import { idleRunner } from '#orchestrator/ports.ts'
import type { RecordLine } from './layout.ts'
import { PersistentActor } from './persistent-actor.ts'
import { RunProgress } from './run-progress.ts'

const FIRST = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
const REVIEW = StepId.parse('review')
const VALIDATE = StepId.parse('validate')

function result(step: StepId): RecordLine {
  return { kind: 'result', step, attempt: 1, outcome: anOutcome() }
}

function actorOn(
  lines: RecordLine[],
  {
    observing = false,
    progressed = false,
    write = async () => {},
  }: { observing?: boolean; progressed?: boolean; write?: (line: RecordLine) => Promise<void> } = {},
) {
  const written: RecordLine[] = []
  const progress = new RunProgress({ observing, progressed, stop: () => {} })
  const actor = new PersistentActor(FIRST, {
    lines,
    machine: { snapshot: () => undefined, send: () => {} },
    progress,
    write: async (_actorId, line) => {
      written.push(line)
      await write(line)
    },
  })
  return { actor, progress, written }
}

function working() {
  const ran: string[] = []
  const work = {
    live: async () => {
      ran.push('live')
      return { outcome: anOutcome() }
    },
    rejoin: async () => {
      ran.push('rejoin')
      return { outcome: anOutcome() }
    },
  }
  return { ran, work }
}

const plain = (step: StepId) => aStepRequest({ ref: anAttemptRef({ step }) })
const lane = (step: StepId) => ({ ...plain(step), laneOf: StepId.parse('checks') })

describe('where an actor stands and works', () => {
  function started() {
    const run = new FeatureRun(
      { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, runner: idleRunner, append: async () => {} },
      { start: { name: 'bugfix', pipeline: aPipeline({ upstream: aLinearUpstream('plan') }) }, records: undefined },
    )
    run.start()
    return run
  }

  it('is read from its machine, with the events it takes and its branches', () => {
    const run = started()
    const feature = run.actorOf(run.actorId)
    expect(feature.view).toMatchObject({ state: 'running', step: 'plan', attempt: 1 })
    expect(feature.step).toBe('plan')
    expect(feature.takes({ type: 'gate.approved' })).toBe(false)
    expect(feature.checkout()).toEqual({ actorId: run.actorId, branch: `feat/${id.FEATURE}`, baseBranch: 'main' })
    run.stop()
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
    run.stop()
  })
})

describe('a step its record holds', () => {
  it('gives the recorded result, and runs and writes nothing', async () => {
    const { actor, written } = actorOn([result(REVIEW)])
    const { ran, work } = working()
    await expect(actor.run(plain(REVIEW), work)).resolves.toEqual(anOutcome())
    expect([ran, written, actor.replaying]).toEqual([[], [], false])
  })

  it('stops the run when the record holds another step', async () => {
    const { actor, progress } = actorOn([result(VALIDATE)])
    await expect(actor.run(plain(REVIEW), working().work)).rejects.toThrow('diverges from the pipeline')
    expect(progress.divergence?.message).toContain('its line 1 holds the result of validate #1')
  })
})

describe('a step its record does not hold', () => {
  it('is rejoined once by a resumed run, whose stopped run had started it', async () => {
    const { actor } = actorOn([])
    const { ran, work } = working()
    await actor.run(plain(REVIEW), work)
    expect(ran).toEqual(['rejoin'])
  })

  it('runs live, and is recorded, once the run went past its records', async () => {
    const { actor, written } = actorOn([], { progressed: true })
    const { ran, work } = working()
    await actor.run(plain(REVIEW), work)
    expect(ran).toEqual(['live'])
    expect(written).toEqual([result(REVIEW)])
  })

  it.each([
    { name: 'another plain step, as only one runs at a time', next: plain(VALIDATE), expected: 'live' },
    { name: 'the same step as a lane, told apart from it', next: lane(REVIEW), expected: 'rejoin' },
  ])('is followed, for $name, by a $expected', async ({ next, expected }) => {
    const { actor } = actorOn([])
    const { ran, work } = working()
    const failing = async () => {
      throw new Error('crashed')
    }
    await expect(actor.run(plain(REVIEW), { live: failing, rejoin: failing })).rejects.toThrow('crashed')
    await actor.run(next, work)
    expect(ran).toEqual([expected])
  })

  it('never settles in a run that only observes', async () => {
    const { actor, written } = actorOn([], { observing: true })
    const { ran, work } = working()
    void actor.run(plain(REVIEW), work)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect([ran, written]).toEqual([[], []])
  })
})

describe('an actor whose line is being written', () => {
  it('settles until the crash of a step that cannot be rejoined is written, then throws it', async () => {
    let release = () => {}
    const { actor, written } = actorOn([], {
      write: () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    })
    const crashed = expect(actor.run(plain(REVIEW), { live: working().work.live })).rejects.toThrow(
      'the run stopped while the step ran',
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(actor.settling).toBe(true)
    release()
    await crashed
    expect(actor.settling).toBe(false)
    expect(written).toMatchObject([{ kind: 'crash', step: REVIEW, error: 'the run stopped while the step ran' }])
  })

  it('no longer settles once the write fails', async () => {
    const { actor } = actorOn([], { progressed: true, write: () => Promise.reject(new Error('disk full')) })
    await expect(actor.run(plain(REVIEW), working().work)).rejects.toThrow('disk full')
    expect(actor.settling).toBe(false)
  })
})
