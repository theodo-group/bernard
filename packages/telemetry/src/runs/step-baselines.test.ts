import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import { fixture } from '#telemetry-test/spans/fixtures.ts'
import { baselinesOf, decisionsByStep, durationsOf } from './step-baselines.ts'

const IMPLEMENT = StepId.parse('implement')
const VALIDATE = StepId.parse('validate')

const stepEvent = (
  step: StepId,
  { type, ...extra }: { type: 'step.start' | 'step.end' } & Record<string, unknown>,
): PastTraceEvent => {
  const event = parseTraceLine(
    JSON.stringify({
      at: '2026-11-27T10:00:00.000Z',
      type,
      where: 'invoices-01',
      attemptId: `invoices-01/01-${step}-1`,
      supervisor: 'none',
      step,
      ticket: '01',
      attempt: 1,
      request: {
        ticket: '01',
        feature: 'invoices',
        step,
        skill: step,
        handoff: step,
        attempt: 1,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
      ...extra,
    }),
  )
  if (event === undefined) {
    throw new Error('not a trace event')
  }
  return event
}

const ended = (
  step: StepId,
  {
    result = 'passed',
    durationMs,
    error,
    usage = { durationMs },
  }: {
    result?: 'passed' | 'failed' | 'blocked'
    durationMs: number
    error?: string
    usage?: { durationMs: number } | null
  },
): PastTraceEvent =>
  stepEvent(step, {
    type: 'step.end',
    outcome: error === undefined ? { result, decisions: [] } : undefined,
    error,
    usage: usage ?? undefined,
  })

const started = (step: StepId, { rejoined }: { rejoined: boolean }): PastTraceEvent =>
  stepEvent(step, { type: 'step.start', rejoined: rejoined || undefined })

const durations = (step: StepId, values: number[]) => values.map((ms) => ({ step, ms }))

describe('the durations of passed attempts', () => {
  it('keeps passed attempts of 5 s and more, and leaves out failed, blocked, crashed and near-zero ones', () => {
    const events = [
      ended(IMPLEMENT, { durationMs: 60_000 }),
      ended(IMPLEMENT, { durationMs: 5_000 }),
      ended(IMPLEMENT, { durationMs: 4_999 }),
      ended(IMPLEMENT, { result: 'failed', durationMs: 60_000 }),
      ended(IMPLEMENT, { result: 'blocked', durationMs: 60_000 }),
      ended(IMPLEMENT, { durationMs: 60_000, error: 'crashed' }),
      ended(VALIDATE, { durationMs: 60_000 }),
    ]

    expect(durationsOf(events)).toEqual([...durations(IMPLEMENT, [60_000, 5_000]), ...durations(VALIDATE, [60_000])])
  })

  it('leaves out an attempt a resumed run rejoined, whose duration starts at the rejoin', () => {
    const events = [
      started(IMPLEMENT, { rejoined: false }),
      started(IMPLEMENT, { rejoined: true }),
      ended(IMPLEMENT, { durationMs: 180_000 }),
      started(VALIDATE, { rejoined: false }),
      ended(VALIDATE, { durationMs: 60_000 }),
    ]

    expect(durationsOf(events)).toEqual(durations(VALIDATE, [60_000]))
  })

  it('leaves out an attempt that reported no usage', () => {
    expect(durationsOf([ended(IMPLEMENT, { durationMs: 60_000, usage: null })])).toEqual([])
  })
})

describe('the baselines of steps', () => {
  it('computes the median and the nearest-rank p90 of a step', () => {
    const baselines = baselinesOf(
      durations(
        IMPLEMENT,
        [10, 50, 20, 40, 30, 60, 70, 80, 90, 100].map((n) => n * 1000),
      ),
    )

    expect(baselines.get(IMPLEMENT)).toEqual({ medianMs: 55_000, p90Ms: 90_000, samples: 10 })
  })

  it('takes the middle duration and the nearest-rank p90 of an odd count', () => {
    expect(baselinesOf(durations(IMPLEMENT, [9, 1, 5, 3, 7])).get(IMPLEMENT)).toMatchObject({ medianMs: 5, p90Ms: 9 })
  })

  it('gives none to a step with fewer than 5 samples', () => {
    expect(baselinesOf(durations(IMPLEMENT, [1, 2, 3, 4])).size).toBe(0)
  })

  it('keeps the steps apart by id', () => {
    const baselines = baselinesOf([...durations(IMPLEMENT, [1, 2, 3, 4, 5]), ...durations(VALIDATE, [10, 20, 30, 40])])

    expect([...baselines.keys()]).toEqual([IMPLEMENT])
    expect(baselines.get(IMPLEMENT)?.samples).toBe(5)
  })
})

type PastDecision = Extract<PastTraceEvent, { type: 'decision' }>['decision']

const decided = (
  step: StepId,
  { status, answer }: { status: 'taken-alone' | 'confirmed' | 'changed'; answer?: string },
): PastDecision => ({
  step,
  ticket: TicketId.parse('01'),
  kind: 'agent',
  attempt: 1,
  id: DecisionId.parse('currency'),
  question: 'Which currency do the invoices use?',
  choice: 'EUR',
  why: 'the ticket bills French customers',
  ...(answer !== undefined && { answer }),
  status,
  detail: `Which currency do the invoices use? ${answer ?? 'EUR'}`,
})

const decisionsIn = (events: PastTraceEvent[]): PastDecision[] =>
  events.flatMap((event) => (event.type === 'decision' ? [event.decision] : []))

const traceOf = (name: string): PastTraceEvent[] =>
  fixture(name).flatMap((line) => {
    const event = parseTraceLine(line)
    return event === undefined ? [] : [event]
  })

describe('the decisions of steps', () => {
  it('counts 4 decisions and a kept share of 0.75 when a human confirmed 3 and changed 1', () => {
    const decisions = [
      decided(IMPLEMENT, { status: 'confirmed' }),
      decided(IMPLEMENT, { status: 'confirmed' }),
      decided(IMPLEMENT, { status: 'changed', answer: 'USD' }),
      decided(IMPLEMENT, { status: 'confirmed' }),
    ]

    expect(decisionsByStep(decisions).get(IMPLEMENT)).toStrictEqual({ count: 4, keptShare: 0.75 })
  })

  it('counts a decision taken alone in the total and leaves it out of the kept share', () => {
    const decisions = [
      decided(IMPLEMENT, { status: 'taken-alone' }),
      decided(IMPLEMENT, { status: 'taken-alone' }),
      decided(IMPLEMENT, { status: 'confirmed' }),
      decided(IMPLEMENT, { status: 'changed', answer: 'USD' }),
    ]

    expect(decisionsByStep(decisions).get(IMPLEMENT)).toStrictEqual({ count: 4, keptShare: 0.5 })
  })

  it('gives no kept share to a step whose decisions were all taken alone', () => {
    const decisions = [decided(IMPLEMENT, { status: 'taken-alone' }), decided(IMPLEMENT, { status: 'taken-alone' })]

    expect(decisionsByStep(decisions).get(IMPLEMENT)).toStrictEqual({ count: 2 })
  })

  it('keeps the steps apart by id', () => {
    const decisions = [
      decided(IMPLEMENT, { status: 'confirmed' }),
      decided(VALIDATE, { status: 'changed', answer: 'USD' }),
      decided(VALIDATE, { status: 'taken-alone' }),
    ]

    expect(decisionsByStep(decisions)).toStrictEqual(
      new Map([
        [IMPLEMENT, { count: 1, keptShare: 1 }],
        [VALIDATE, { count: 2, keptShare: 0 }],
      ]),
    )
  })

  it('counts no decision for a gate approved without a human', () => {
    const events = traceOf('gates')

    expect(decisionsIn(events)).toHaveLength(1)
    expect(decisionsByStep(decisionsIn(events)).size).toBe(0)
  })

  it('counts zero decisions for a past run whose step returned an open question', () => {
    const events = traceOf('questions')

    expect(events).toHaveLength(fixture('questions').length)
    expect(decisionsIn(events).map(({ kind }) => kind)).toStrictEqual(['open-questions'])
    expect(decisionsByStep(decisionsIn(events)).size).toBe(0)
  })

  it.each(['straight', 'retry', 'resumed'])(
    'reads every line of the past trace %s, written before decisions, and counts no decision',
    (name) => {
      const events = traceOf(name)

      expect(events).toHaveLength(fixture(name).length)
      expect(decisionsByStep(decisionsIn(events)).size).toBe(0)
    },
  )

  it('keeps the durations of a past run with an open question', () => {
    expect(durationsOf(traceOf('questions'))).toStrictEqual(durations(IMPLEMENT, [60_000, 60_000]))
  })
})
