import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import { fakeRecords } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { anOutcome } from '@bernard/testing/step'
import { idle } from '@bernard/testing/waits'
import { expect, it, onTestFinished, vi } from 'vitest'
import { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import { type History, outcomeOf, readHistory } from '#orchestrator/history/history.ts'
import { idleRunner, type StepRunner } from '#orchestrator/ports.ts'
import { startFeature } from '#orchestrator/record/record.ts'
import { type Records, startOf } from '#orchestrator/record/records.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { FeatureView } from '#orchestrator/status/feature-view.ts'
import { type FeatureSnapshot, snapshotOf } from '#orchestrator/status/status.ts'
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

const FIRST = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)

function randomRunner(random: () => number) {
  const running: (() => void)[] = []
  const runner: StepRunner = {
    run: async (request) => {
      await new Promise<void>((resolve) => running.push(resolve))
      if (request.ref.actorId.ticket === undefined) {
        const tickets = request.ref.step === 'tickets' ? { tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] } : {}
        return { outcome: anOutcome(tickets) }
      }
      return drawnRun(random())
    },
  }
  const endOne = () => running.splice(Math.floor(random() * running.length), 1)[0]?.()
  return { runner, endOne }
}

function standingOf(snapshot: FeatureSnapshot) {
  const view = FeatureView.of(snapshot)
  const context = snapshotOf(snapshot, FIRST)?.context
  const exhausted =
    context !== undefined && 'exhausted' in context && Array.isArray(context.exhausted) ? context.exhausted : []
  return {
    ended: [view.upstream, ...view.tickets].every(({ state }) => state === 'done'),
    done: view.tickets.filter(({ state }) => state === 'done').map(({ ticket }) => ticket),
    exhausted: [...new Set(exhausted)].toSorted(),
  }
}

// Warning: one step ends or one event is sent per round, and the round after starts once the machines settled: the seed
// alone decides the order of the lines, whatever the load of the machine.
async function randomSteps(pipeline: Pipeline, seed: number) {
  const random = randomOf(seed)
  const written = { feature: 0, ticket: 0 }
  const store = fakeRecords(async ({ ticket }) => {
    written[ticket === undefined ? 'feature' : 'ticket'] += 1
  })
  const { runner, endOne } = randomRunner(random)
  const run = await startFeature({
    feature: id.FEATURE,
    naming: DEFAULT_BRANCH_NAMING,
    name: 'feature',
    pipeline,
    runner,
    append: store.append,
  })
  const steps: { written: typeof written; standing: ReturnType<typeof standingOf> }[] = []
  const keep = () => steps.push({ written: { ...written }, standing: standingOf(run.snapshot) })
  run.start()
  for (let round = 0; round < 120 && run.snapshot.status === 'active'; round += 1) {
    await idle()
    keep()
    const drawn = random()
    const event = ANSWERS.find(([below]) => drawn < below)?.[1]
    const ticket = run.actorOf(FIRST).snapshot
    if (event !== undefined && ticket?.status === 'active' && ticket.can(event)) {
      await run.send({ type: 'ticket', ticket: id.FIRST_TICKET, event })
    } else {
      endOne()
    }
  }
  await run.settled()
  keep()
  run.stop()
  return { records: store.records(), steps }
}

// Warning: the runner and the human draw from the same random numbers: on real timers, which draws first would change
// from one run to the next, and a seed would not give the same records.
async function randomRun(pipeline: Pipeline, seed: number) {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const running = randomSteps(pipeline, seed)
  await vi.runAllTimersAsync()
  const run = await running
  vi.useRealTimers()
  return run
}

async function replayOf(records: Records) {
  const run = new FeatureRun(
    { feature: id.FEATURE, naming: DEFAULT_BRANCH_NAMING, runner: idleRunner, append: async () => {} },
    { start: startOf(id.FEATURE, records), records, observing: true },
  )
  run.start()
  await run.replayed()
  const standing = standingOf(run.snapshot)
  run.stop()
  return standing
}

async function historyOf(records: Records): Promise<History> {
  const history = await readHistory(id.FEATURE, async ({ ticket }) =>
    (ticket === undefined ? records.feature : (records.tickets[ticket] ?? []))
      .map((line) => JSON.stringify(line))
      .join('\n'),
  )
  if (history === undefined) {
    throw new Error('the run wrote no record')
  }
  return history
}

// Warning: the first line written to the feature's record is its start, which a history holds apart from its lines.
function readAfter(history: History, written: { feature: number; ticket: number }) {
  const { ended, done, exhausted } = outcomeOf({
    ...history,
    feature: history.feature.slice(0, written.feature - 1),
    tickets: { [id.FIRST_TICKET]: (history.tickets[id.FIRST_TICKET] ?? []).slice(0, written.ticket) },
  })
  return { ended, done, exhausted: (exhausted[id.FIRST_TICKET] ?? []).toSorted() }
}

// Warning: these seeds are picked, not the first ones: of 600 per graph, their runs together catch the most bugs planted
// in `walk.ts`, and more seeds only cost time.
it.each([
  { of: 'a reviewed graph', graph: reviewed, seeds: [251] },
  { of: 'a gated graph', graph: gated, seeds: [191] },
  { of: 'a parallel graph', graph: parallel, seeds: [5] },
  { of: 'a parallel graph with a lane of several steps', graph: looped, seeds: [273, 283, 497, 567] },
])(
  'reads from the lines of $of, after each step, what its machines and its replay tell: whether it ended, its done tickets, its exhausted steps',
  async ({ graph, seeds }) => {
    const pipeline = aPipeline({
      maxCrashes: 1,
      delivery: { segments: { 'review-loop': REVIEW_LOOP }, graphs: { ticket: graph } },
    })
    const exhausted: string[] = []
    for (const seed of seeds) {
      const { records, steps } = await randomRun(pipeline, seed)
      const history = await historyOf(records)
      const standings = steps.map(({ standing }) => standing)
      expect(steps.map(({ written }) => readAfter(history, written))).toEqual(standings)
      expect(standings.at(-1)?.ended).toBe(true)
      expect(await replayOf(records)).toEqual(standings.at(-1))
      exhausted.push(...standings.flatMap((standing) => standing.exhausted))
    }
    expect(exhausted).not.toEqual([])
  },
)

it('makes the same run of the same seed', async () => {
  const pipeline = aPipeline({ maxCrashes: 1, delivery: { graphs: { ticket: parallel } } })
  expect(await randomRun(pipeline, 1)).toEqual(await randomRun(pipeline, 1))
})
