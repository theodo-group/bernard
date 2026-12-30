import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { outcomeOf, readHistory, stepsHandingOff } from './history.ts'

const result = (step: string, outcome: object = {}) => ({
  kind: 'result',
  step,
  attempt: 1,
  outcome: { result: 'passed', decisions: [], ...outcome },
})
const failed = (step: string) => result(step, { result: 'failed' })

const TICKETS = result('tickets', { tickets: [{ id: '01', dependsOn: [] }] })

const V0_1_3 = {
  upstream: [{ id: 'plan', mode: 'auto' }],
  maxCrashes: 2,
  delivery: {
    graphs: {
      ticket: {
        start: 'implement',
        maxFailures: 2,
        steps: {
          implement: { prompt: 'implement', onPass: 'review' },
          review: {
            prompt: 'review',
            onPass: 'pull-request',
            onFail: 'implement',
            onExhausted: 'pull-request',
            handoff: 'code-review',
          },
          'pull-request': { prompt: 'pull-request', onPass: 'DONE', onExhausted: 'BLOCK' },
        },
      },
    },
  },
}

const AUDIT = {
  start: 'audit',
  maxFailures: 2,
  steps: { audit: { onPass: 'report' }, report: { onPass: 'DONE' } },
}

async function historyOf({
  pipeline = V0_1_3,
  feature = [result('plan'), TICKETS],
  ticket = [],
}: {
  pipeline?: unknown
  feature?: object[]
  ticket?: object[]
}) {
  const start = { kind: 'start', name: 'feature', pipeline }
  const log = (lines: object[]) => lines.map((line) => JSON.stringify(line)).join('\n')
  const history = await readHistory(id.FEATURE, async (actorId) =>
    actorId.ticket === undefined ? log([start, ...feature]) : log(ticket),
  )
  if (history === undefined) {
    throw new Error('the feature has a record')
  }
  return history
}

describe('the history of a feature on a pipeline today’s schema refuses', () => {
  it('ended once each of its tickets passed the step that leads to DONE', async () => {
    const history = await historyOf({ ticket: [result('implement'), result('review'), result('pull-request')] })
    expect(outcomeOf(history)).toEqual({ ended: true, done: ['01'], exhausted: {}, strays: {} })
  })

  it('did not end while a ticket is short of DONE', async () => {
    const history = await historyOf({ ticket: [result('implement'), result('review')] })
    expect(outcomeOf(history)).toMatchObject({ ended: false, done: [] })
  })

  it('did not end when its tickets step never passed', async () => {
    const history = await historyOf({ feature: [result('plan')] })
    expect(outcomeOf(history).ended).toBe(false)
  })

  it('ended when its upstream reached DONE without a tickets step', async () => {
    const pipeline = { ...V0_1_3, upstream: AUDIT }
    const history = await historyOf({ pipeline, feature: [result('audit'), result('report')] })
    expect(outcomeOf(history)).toEqual({ ended: true, done: [], exhausted: {}, strays: {} })
  })

  it('did not end while its upstream is short of DONE without a tickets step', async () => {
    const history = await historyOf({ pipeline: { ...V0_1_3, upstream: AUDIT }, feature: [result('audit')] })
    expect(outcomeOf(history).ended).toBe(false)
  })

  it('exhausts a step at the failure past its maximum', async () => {
    const fail = [result('implement'), failed('review')]
    const twice = await historyOf({ ticket: [...fail, ...fail] })
    const thrice = await historyOf({ ticket: [...fail, ...fail, ...fail] })
    expect(outcomeOf(twice).exhausted).toEqual({})
    expect(outcomeOf(thrice).exhausted).toEqual({ '01': ['review'] })
  })

  it('runs every lane again on the retry of a lane out of failures', async () => {
    const graph = {
      start: 'checks',
      maxFailures: 0,
      steps: {
        checks: { parallel: ['validate', 'review'], onPass: 'DONE' },
        validate: { prompt: 'validate' },
        review: { prompt: 'review', onPass: 'checks', onFail: 'fix' },
        fix: { prompt: 'fix', onPass: 'review' },
      },
    }
    const history = await historyOf({
      pipeline: { ...V0_1_3, delivery: { graphs: { ticket: graph } } },
      ticket: [
        failed('validate'),
        failed('review'),
        { kind: 'event', event: { type: 'retry', step: 'checks' } },
        result('review'),
        result('validate'),
      ],
    })
    expect(outcomeOf(history)).toMatchObject({ done: ['01'], exhausted: { '01': ['review'] } })
  })

  it('names the steps of a ticket its graph does not declare', async () => {
    const history = await historyOf({ ticket: [result('implement'), result('deploy')] })
    expect(outcomeOf(history).strays).toEqual({ '01': ['deploy'] })
  })

  it('names the steps that hand off a code review', async () => {
    expect([...stepsHandingOff(await historyOf({}), 'code-review')]).toEqual(['review'])
  })

  it('names the steps of the downstream that hand off a code review', async () => {
    const downstream = { start: 'final', steps: { final: { prompt: 'review', handoff: 'code-review' } } }
    const history = await historyOf({ pipeline: { ...V0_1_3, downstream } })
    expect([...stepsHandingOff(history, 'code-review')]).toContain('final')
  })

  it('reads its lines when nothing of its pipeline does', async () => {
    const history = await historyOf({ pipeline: 'unknown', ticket: [result('implement')] })
    expect(history.tickets[id.FIRST_TICKET]).toHaveLength(1)
    expect(outcomeOf(history)).toMatchObject({ ended: false, done: [] })
  })
})
