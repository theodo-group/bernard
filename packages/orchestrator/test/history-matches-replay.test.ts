import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { type StepId, TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline'
import { fakeRecords } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { HumanEvent } from '#orchestrator/answer.ts'
import { TICKET_ACTOR_PREFIX } from '#orchestrator/feature.ts'
import { outcomeOf, readHistory } from '#orchestrator/history/history.ts'
import { idleRunner, type StepRunner } from '#orchestrator/ports.ts'
import { launch, replayed, startFeature } from '#orchestrator/record/record.ts'
import { type Records, startOf } from '#orchestrator/records.ts'
import { featureView, pipelineSnapshot, ticketSnapshot } from '#orchestrator/status.ts'
import type { StepRun } from '#orchestrator/step/step.ts'

const REPORT = { report: { prompt: 'report', onPass: 'DONE' } }

const reviewed = {
  start: 'implement',
  steps: {
    implement: { prompt: 'implement', onPass: 'validate' },
    validate: { prompt: 'validate', onPass: 'code-review', onFail: 'implement' },
    'code-review': {
      prompt: 'code-review',
      onPass: 'report',
      onFail: 'apply-review',
      onExhausted: 'report',
      maxFailures: 1,
    },
    'apply-review': { prompt: 'apply-review', onPass: 'code-review' },
    ...REPORT,
  },
}
const gated = {
  start: 'implement',
  steps: {
    implement: { prompt: 'implement', onPass: 'human-review' },
    'human-review': { gate: true, onPass: 'validate', onChanges: 'implement' },
    validate: { prompt: 'validate', onPass: 'report', onFail: 'implement' },
    ...REPORT,
  },
}
const parallel = {
  start: 'implement',
  steps: {
    implement: { prompt: 'implement', onPass: 'checks' },
    checks: { parallel: ['validate', 'review'], onPass: 'report', onFail: 'implement', maxFailures: 1 },
    validate: { prompt: 'validate' },
    review: { prompt: 'review' },
    ...REPORT,
  },
}

const REVIEW_LOOP = {
  start: 'look',
  exits: ['ok'],
  steps: {
    look: { prompt: 'look', onPass: 'ok', onFail: 'fix', maxFailures: 1 },
    fix: { prompt: 'fix', onPass: 'look' },
  },
}
const looped = {
  ...parallel,
  steps: { ...parallel.steps, review: { segment: 'review-loop', exits: { ok: 'checks' } } },
}

const ANSWERS: [number, HumanEvent][] = [
  [0.35, { type: 'retry' }],
  [0.55, { type: 'gate.approved' }],
  [0.65, { type: 'gate.changesRequested', feedback: 'Again.' }],
  [0.68, { type: 'block', reason: 'Hold on.' }],
  [0.7, { type: 'fresh' }],
]

function randomOf(seed: number): () => number {
  let state = seed * 7919 + 13
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function drawnRun(drawn: number): StepRun {
  if (drawn < 0.1) {
    throw new Error('the session crashed')
  }
  if (drawn < 0.4) {
    return { outcome: anOutcome({ result: 'failed' }) }
  }
  return { outcome: anOutcome({ result: drawn < 0.45 ? 'blocked' : 'passed' }) }
}

function randomRunner(random: () => number) {
  const running: (() => void)[] = []
  const runner: StepRunner = {
    run: async (request) => {
      await new Promise<void>((resolve) => running.push(resolve))
      if (request.ticket === undefined) {
        const tickets = request.step === 'tickets' ? { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] } : {}
        return { outcome: anOutcome(tickets) }
      }
      return drawnRun(random())
    },
  }
  const endOne = () => running.splice(Math.floor(random() * running.length), 1)[0]?.()
  return { runner, endOne }
}

// Warning: one step ends or one event is sent per round, and the round after starts once the machines settled: the seed
// alone decides the order of the lines, whatever the load of the machine.
async function randomRecords(pipeline: Pipeline, seed: number) {
  const random = randomOf(seed)
  const store = fakeRecords()
  const { runner, endOne } = randomRunner(random)
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'feature',
    pipeline,
    runner,
    append: store.append,
  })
  run.actor.start()
  for (let round = 0; round < 120 && run.actor.getSnapshot().status === 'active'; round += 1) {
    await new Promise((resolve) => setImmediate(resolve))
    const drawn = random()
    const event = ANSWERS.find(([below]) => drawn < below)?.[1]
    const ticket = ticketSnapshot(run.actor.getSnapshot(), id.FIRST_TICKET)
    if (event !== undefined && ticket?.status === 'active' && ticket.can(event)) {
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event })
    } else {
      endOne()
    }
  }
  run.actor.stop()
  await run.settled()
  return store.records()
}

// Warning: the runner and the human draw from the same random numbers: on real timers, which draws first would change
// from one run to the next, and a seed would not give the same records.
async function randomRuns(pipeline: Pipeline, seeds: number) {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const running = Promise.all(Array.from({ length: seeds }, (_, seed) => randomRecords(pipeline, seed)))
  await vi.runAllTimersAsync()
  const records = await running
  vi.useRealTimers()
  return records
}

async function replayOf(records: Records) {
  const exhausted: Record<TicketId, StepId[]> = {}
  const run = launch(
    {
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      runner: idleRunner,
      append: async () => {},
      inspect: (event) => {
        const actor = pipelineSnapshot(event)
        if (actor?.actor.startsWith(TICKET_ACTOR_PREFIX) && 'exhausted' in actor.snapshot.context) {
          const steps = actor.snapshot.context.exhausted
          exhausted[TicketId.parse(actor.actor.slice(TICKET_ACTOR_PREFIX.length))] = Array.isArray(steps) ? steps : []
        }
      },
    },
    { start: startOf(id.FEATURE, records), records, observing: true },
  )
  run.actor.start()
  await replayed(run)
  const view = featureView(id.FEATURE, run.actor.getSnapshot())
  run.actor.stop()
  return {
    ended: [view.upstream, ...view.tickets].every(({ state }) => state === 'done'),
    done: view.tickets.filter(({ state }) => state === 'done').map(({ ticket }) => ticket),
    exhausted: [...new Set(exhausted[id.FIRST_TICKET])].toSorted(),
  }
}

async function linesOf(records: Records) {
  const history = await readHistory(id.FEATURE, async ({ ticket }) =>
    (ticket === undefined ? records.feature : (records.tickets[ticket] ?? []))
      .map((line) => JSON.stringify(line))
      .join('\n'),
  )
  if (history === undefined) {
    throw new Error('the run wrote no record')
  }
  const { ended, done, exhausted } = outcomeOf(history)
  return { ended, done, exhausted: (exhausted[id.FIRST_TICKET] ?? []).toSorted() }
}

it.each([
  ['a reviewed graph', reviewed],
  ['a gated graph', gated],
  ['a parallel graph', parallel],
  ['a parallel graph with a lane of several steps', looped],
])(
  'reads from the lines of %s what its replay tells: whether it ended, its done tickets, its exhausted steps',
  async (_, graph) => {
    const pipeline = aPipeline({
      maxCrashes: 1,
      delivery: { segments: { 'review-loop': REVIEW_LOOP }, graphs: { ticket: graph } },
    })
    const records = await randomRuns(pipeline, 25)
    const replays = await Promise.all(records.map(replayOf))
    expect(replays.some(({ ended }) => ended)).toBe(true)
    expect(replays.some(({ exhausted }) => exhausted.length > 0)).toBe(true)
    expect(await Promise.all(records.map(linesOf))).toEqual(replays)
  },
)

it('writes the same records for the same seed', async () => {
  const pipeline = aPipeline({
    maxCrashes: 1,
    delivery: { segments: { 'review-loop': REVIEW_LOOP }, graphs: { ticket: looped } },
  })
  const alone = await randomRecords(pipeline, 1)
  const [among] = await Promise.all([1, 2, 3, 4].map((seed) => randomRecords(pipeline, seed)))
  expect(among).toEqual(alone)
})
