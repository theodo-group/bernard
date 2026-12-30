import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import { stepsOf } from './steps.ts'

const at = '2026-01-01T00:00:00.000Z'
const event = (fields: Record<string, unknown>): PastTraceEvent => {
  const parsed = parseTraceLine(JSON.stringify({ at, ...fields }))
  if (parsed === undefined) {
    throw new Error(`not a trace event: ${JSON.stringify(fields)}`)
  }
  return parsed
}

const attemptOf = (step: string) => `invoices/${step}-1`
const start = (step: string) =>
  event({
    type: 'step.start',
    where: 'invoices',
    attemptId: attemptOf(step),
    supervisor: 'none',
    step,
    attempt: 1,
    request: { feature: 'invoices', step },
  })
const end = (step: string, result: 'passed' | 'failed' = 'passed') =>
  event({
    type: 'step.end',
    where: 'invoices',
    attemptId: attemptOf(step),
    step,
    attempt: 1,
    outcome: { result, openQuestions: [] },
  })
const ran = (step: string, result?: 'passed' | 'failed') => [start(step), end(step, result)]
const waitingAt = (step: string) =>
  event({
    type: 'state',
    actor: 'feature',
    paths: step,
    view: { state: 'waiting', step, on: 'human', accepts: ['gate.approved'] },
  })

function shown(upstream: Record<string, unknown>, events: PastTraceEvent[]) {
  const pipeline = event({
    type: 'run.pipeline',
    pipelineName: 'feature',
    pipeline: {
      upstream: { start: 'plan', steps: upstream },
      delivery: {
        graphs: {},
        segments: {
          adr: {
            start: 'proposed',
            steps: {
              proposed: { onPass: 'accepted', onFail: { 'adr-proposed': 'review' } },
              review: { gate: true, onPass: 'accept', onChanges: 'changes-requested' },
              accept: { onPass: 'accepted' },
            },
          },
        },
      },
    },
  })
  if (pipeline.type !== 'run.pipeline') {
    throw new Error('not a pipeline')
  }
  return stepsOf({ run: 'run-1', pipeline }, events).map(({ step, status, downstream }) => [
    step,
    status,
    ...(downstream ? ['downstream'] : []),
  ])
}

describe('the upstream steps of a run', () => {
  const detour = {
    plan: { onPass: 'check' },
    check: { onPass: 'tickets', onFail: { proposed: 'review' } },
    review: { gate: true, onPass: 'accept', onChanges: 'plan' },
    accept: { onPass: 'tickets' },
    tickets: { onPass: 'DELIVER' },
  }

  it('leave out a detour the run did not take', () => {
    expect(shown(detour, [...ran('plan'), ...ran('check'), ...ran('tickets')])).toEqual([
      ['plan', 'passed'],
      ['check', 'passed'],
      ['tickets', 'passed'],
    ])
  })

  it('show a detour the run took where it took it, its gate included', () => {
    const events = [...ran('plan'), ...ran('check', 'failed'), waitingAt('review'), ...ran('accept')]
    expect(shown(detour, events)).toEqual([
      ['plan', 'passed'],
      ['check', 'failed'],
      ['review', undefined],
      ['accept', 'passed'],
      ['tickets', undefined],
    ])
  })
})

describe('the downstream steps of a run', () => {
  const upstream = { plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } }

  it('are the steps of the feature its upstream does not declare, once they ran', () => {
    expect(shown(upstream, [...ran('plan'), ...ran('tickets')])).toEqual([
      ['plan', 'passed'],
      ['tickets', 'passed'],
    ])
    expect(shown(upstream, [...ran('plan'), ...ran('tickets'), ...ran('sync--pull')])).toEqual([
      ['plan', 'passed'],
      ['tickets', 'passed'],
      ['sync', 'passed', 'downstream'],
    ])
  })
})

describe('the segment call of a run’s upstream', () => {
  const call = {
    plan: { onPass: 'adr' },
    adr: { segment: 'adr', exits: { accepted: 'tickets', 'changes-requested': 'plan' } },
    tickets: { onPass: 'DELIVER' },
  }

  it('is one step before it starts', () => {
    expect(shown(call, [start('plan')])).toEqual([
      ['plan', 'running'],
      ['adr', undefined],
      ['tickets', undefined],
    ])
  })

  it('stands where the last of its steps does', () => {
    const events = [...ran('plan'), ...ran('adr--proposed', 'failed'), waitingAt('adr--review'), start('adr--accept')]
    expect(shown(call, events)).toEqual([
      ['plan', 'passed'],
      ['adr', 'running'],
      ['tickets', undefined],
    ])
  })

  it('does not stand failed once the failure led to its gate', () => {
    const events = [...ran('plan'), ...ran('adr--proposed', 'failed'), waitingAt('adr--review')]
    expect(shown(call, events)[1]).toEqual(['adr', undefined])
  })
})
