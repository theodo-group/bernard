import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepOutcome } from '@bernard/orchestrator/step/step'
import { describe, expect, it } from 'vitest'
import { profileSteps } from './step-profile.ts'

const passed: StepOutcome = { result: 'passed', decisions: [] }
const failed: StepOutcome = { result: 'failed', decisions: [] }

function result(
  { step, attempt, outcome }: { step: string; attempt: number; outcome: StepOutcome },
  extra: object = {},
): RecordLine {
  return { kind: 'result', step: StepId.parse(step), attempt, outcome, ...extra }
}

const usage = (durationMs: number, extra: object = {}) => ({ usage: { durationMs, ...extra } })

describe('profileSteps', () => {
  it('takes the lower-middle median of an even count and the nearest-rank p90', () => {
    const lines = [4, 1, 3, 2].map((ms, index) =>
      result({ step: 'implement', attempt: index + 1, outcome: passed }, usage(ms * 1000)),
    )
    const [profile] = profileSteps([lines])
    expect(profile).toMatchObject({ medianMs: 2000, p90Ms: 4000 })
  })

  it('takes the nearest-rank p90 of ten durations as the ninth', () => {
    const lines = Array.from({ length: 10 }, (_, index) =>
      result({ step: 'implement', attempt: index + 1, outcome: passed }, usage(index + 1)),
    )
    expect(profileSteps([lines])[0]).toMatchObject({ p90Ms: 9 })
  })

  it('sums tokens and cost, and lists the distinct models and efforts sorted', () => {
    const lines = [
      result(
        { step: 'implement', attempt: 1, outcome: failed },
        {
          ...usage(1, { inputTokens: 10, outputTokens: 2, costUsd: 0.5 }),
          model: 'b',
          effort: 'low',
        },
      ),
      result(
        { step: 'implement', attempt: 2, outcome: passed },
        { ...usage(1, { inputTokens: 5, costUsd: 0.25 }), model: 'a', effort: 'high' },
      ),
      result(
        { step: 'implement', attempt: 3, outcome: passed },
        { ...usage(1, { outputTokens: 1 }), model: 'a', effort: 'high' },
      ),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({
      inputTokens: 15,
      outputTokens: 3,
      costUsd: 0.75,
      models: ['a', 'b'],
      efforts: ['high', 'low'],
    })
  })

  it('omits costUsd and the token sums when no line holds one', () => {
    const [profile] = profileSteps([[result({ step: 'implement', attempt: 1, outcome: passed }, usage(5))]])
    expect(profile).not.toHaveProperty('costUsd')
    expect(profile).not.toHaveProperty('inputTokens')
    expect(profile).not.toHaveProperty('outputTokens')
  })

  it('rounds the summed cost to a micro-dollar', () => {
    const lines = [
      result({ step: 'implement', attempt: 1, outcome: failed }, usage(1, { costUsd: 0.1 })),
      result({ step: 'implement', attempt: 2, outcome: passed }, usage(1, { costUsd: 0.2 })),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({ costUsd: 0.3 })
  })

  it('gives a step with no usage no duration, a total of 0 and every attempt without usage', () => {
    const [profile] = profileSteps([
      [
        result({ step: 'tickets', attempt: 1, outcome: passed }),
        result({ step: 'tickets', attempt: 2, outcome: passed }),
      ],
    ])
    expect(profile).toEqual({
      step: 'tickets',
      attempts: 2,
      firstPassRate: 1,
      passedAfterRetryRate: 0,
      notPassedRate: 0,
      totalMs: 0,
      models: [],
      tiers: [],
      efforts: [],
      withoutUsage: 2,
      withoutModel: 2,
      machines: [],
      withoutMachine: 2,
      interventions: 0,
    })
  })

  it('lists the distinct tiers sorted', () => {
    const lines = [
      result({ step: 'implement', attempt: 1, outcome: failed }, { model: 'm', tier: 'fast' }),
      result({ step: 'implement', attempt: 2, outcome: failed }, { model: 'm', tier: 'deep' }),
      result({ step: 'implement', attempt: 3, outcome: failed }, { model: 'm', tier: 'balanced' }),
      result({ step: 'implement', attempt: 4, outcome: passed }, { model: 'm', tier: 'deep' }),
      result({ step: 'implement', attempt: 5, outcome: passed }, { model: 'm' }),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({ tiers: ['balanced', 'deep', 'fast'], withoutModel: 0 })
  })

  it('counts the result and crash lines without a model in withoutModel', () => {
    const lines: RecordLine[] = [
      { kind: 'crash', step: StepId.parse('implement'), attempt: 1, error: 'died', tier: 'deep' },
      { kind: 'crash', step: StepId.parse('implement'), attempt: 2, error: 'died', model: 'm' },
      result({ step: 'implement', attempt: 3, outcome: failed }, { tier: 'deep', ...usage(1) }),
      result({ step: 'implement', attempt: 4, outcome: passed }, { model: 'm' }),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({ attempts: 4, withoutModel: 2, models: ['m'], tiers: ['deep'] })
  })

  it('counts a retried step as no first pass, and the first attempt of each record', () => {
    const retried = [
      result({ step: 'implement', attempt: 1, outcome: failed }),
      result({ step: 'implement', attempt: 2, outcome: passed }),
    ]
    const clean = [result({ step: 'implement', attempt: 1, outcome: passed })]
    expect(profileSteps([retried, clean])[0]).toMatchObject({ attempts: 3, firstPassRate: 0.5 })
  })

  it('counts a crash as an attempt with the usage it holds, and a first-attempt crash as no first pass', () => {
    const lines: RecordLine[] = [
      { kind: 'crash', step: StepId.parse('implement'), attempt: 1, error: 'died', ...usage(9) },
      result({ step: 'implement', attempt: 2, outcome: passed }),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({ attempts: 2, firstPassRate: 0, totalMs: 9, withoutUsage: 1 })
  })

  it('reads the outcome of a first attempt whose scope check settled it', () => {
    const pending = (outcome: StepOutcome): RecordLine[] => [
      result({ step: 'implement', attempt: 1, outcome: passed }, { scopeCheck: { checkpoint: 'c' } }),
      { kind: 'scope', step: StepId.parse('implement'), attempt: 1, outcome },
    ]
    expect(profileSteps([pending(passed), pending(failed)])[0]).toMatchObject({ attempts: 2, firstPassRate: 0.5 })
  })

  it('ranks the steps by total duration, the longest first', () => {
    const lines = [
      result({ step: 'quick', attempt: 1, outcome: passed }, usage(1)),
      result({ step: 'slow', attempt: 1, outcome: passed }, usage(9)),
    ]
    expect(profileSteps([lines]).map(({ step }) => step)).toEqual(['slow', 'quick'])
  })

  it('sums the AI credits apart from the cost, and omits them when no line holds any', () => {
    const lines = [
      result({ step: 'implement', attempt: 1, outcome: failed }, usage(1, { aiCredits: 1.5 })),
      result({ step: 'implement', attempt: 2, outcome: passed }, usage(1, { aiCredits: 0.25, costUsd: 2 })),
      result({ step: 'review', attempt: 1, outcome: passed }, usage(1, { costUsd: 1 })),
    ]
    const [implement, review] = profileSteps([lines])
    expect(implement).toMatchObject({ step: 'implement', aiCredits: 1.75, costUsd: 2 })
    expect(review).not.toHaveProperty('aiCredits')
  })

  it('splits the first attempts of each record into passed first time, passed after a retry and not passed', () => {
    const retried = [
      result({ step: 'implement', attempt: 1, outcome: failed }),
      result({ step: 'implement', attempt: 2, outcome: passed }),
    ]
    const clean = [result({ step: 'implement', attempt: 1, outcome: passed })]
    const stuck: RecordLine[] = [
      { kind: 'crash', step: StepId.parse('implement'), attempt: 1, error: 'died' },
      result({ step: 'implement', attempt: 2, outcome: { result: 'blocked', decisions: [] } }),
    ]
    const failing = [result({ step: 'implement', attempt: 1, outcome: failed })]
    expect(profileSteps([retried, clean, stuck, failing])[0]).toMatchObject({
      attempts: 6,
      firstPassRate: 0.25,
      passedAfterRetryRate: 0.25,
      notPassedRate: 0.5,
    })
  })

  it('counts an attempt whose scope check failed as not passed', () => {
    const lines: RecordLine[] = [
      result({ step: 'implement', attempt: 1, outcome: passed }, { scopeCheck: { checkpoint: 'c' } }),
      { kind: 'scope', step: StepId.parse('implement'), attempt: 1, outcome: failed },
    ]
    expect(profileSteps([lines])[0]).toMatchObject({ attempts: 1, firstPassRate: 0, notPassedRate: 1 })
  })

  it('counts the interventions a human made on each step, a feature block fanned to its tickets once', () => {
    const implement = StepId.parse('implement')
    const intervention = (event: Extract<RecordLine, { kind: 'event' }>['event']): RecordLine => ({
      kind: 'event',
      event,
    })
    const feature: RecordLine[] = [
      intervention({ type: 'block', reason: 'the spec changes', step: implement }),
      intervention({ type: 'retry', step: implement }),
    ]
    const ticket: RecordLine[] = [
      result({ step: 'implement', attempt: 1, outcome: failed }),
      intervention({ type: 'block', reason: 'the spec changes', byFeature: true, step: implement }),
      intervention({ type: 'retry', step: implement }),
      intervention({ type: 'allow', paths: ['.github/x.yml'], by: 'Ada', step: implement }),
      intervention({ type: 'retry', step: implement }),
      intervention({ type: 'gate.approved' }),
      intervention({ type: 'block', reason: 'no step recorded' }),
      result({ step: 'implement', attempt: 2, outcome: passed }),
      result({ step: 'validate', attempt: 1, outcome: passed }),
    ]
    const profiles = profileSteps([feature, ticket])
    expect(profiles.map(({ step, interventions }) => [step, interventions])).toEqual([
      ['implement', 4],
      ['validate', 0],
    ])
  })

  it('adds the decisions of a step to its profile and leaves its other figures as they were', () => {
    const implement = StepId.parse('implement')
    const decided = (status: 'confirmed' | 'changed' | 'taken-alone'): RecordLine => ({
      kind: 'decision',
      decision: {
        step: implement,
        ticket: TicketId.parse('01'),
        kind: 'agent',
        attempt: 1,
        id: DecisionId.parse('currency'),
        question: 'Which currency?',
        choice: 'EUR',
        why: 'French customers',
        status,
        detail: 'Which currency? EUR',
      },
    })
    const lines = [
      result({ step: 'implement', attempt: 1, outcome: failed }, { ...usage(2000, { costUsd: 0.5 }), model: 'a' }),
      result({ step: 'implement', attempt: 2, outcome: passed }, { ...usage(4000, { costUsd: 0.25 }), model: 'a' }),
      result({ step: 'validate', attempt: 1, outcome: passed }, usage(1000)),
    ]
    const before = profileSteps([lines])
    const after = profileSteps([
      [...lines, decided('confirmed'), decided('changed'), decided('taken-alone'), decided('confirmed')],
    ])
    expect(after).toEqual([{ ...before[0], decisions: { count: 4, keptShare: 2 / 3 } }, before[1]])
    expect(after[1]).not.toHaveProperty('decisions')
  })

  it('gives each runner, platform and method a row of its own, with the lower-middle median and the highest figure', () => {
    const coder = { runner: 'coder', platform: 'linux', method: 'pss-smaps' }
    const local = { runner: 'local', platform: 'macos', method: 'footprint' }
    const lines: RecordLine[] = [
      result(
        { step: 'implement', attempt: 1, outcome: failed },
        usage(1, { cpuMs: 400, peakMemoryBytes: 30, machine: coder }),
      ),
      result(
        { step: 'implement', attempt: 2, outcome: failed },
        usage(1, { cpuMs: 100, peakMemoryBytes: 10, machine: coder }),
      ),
      result({ step: 'implement', attempt: 3, outcome: failed }, usage(1, { cpuMs: 300, machine: coder })),
      result(
        { step: 'implement', attempt: 4, outcome: failed },
        usage(1, { cpuMs: 200, peakMemoryBytes: 20, machine: coder }),
      ),
      {
        kind: 'crash',
        step: StepId.parse('implement'),
        attempt: 5,
        error: 'died',
        ...usage(1, { peakMemoryBytes: 7000, machine: local }),
      },
      result({ step: 'implement', attempt: 6, outcome: passed }, usage(1, { peakMemoryBytes: 5000, machine: local })),
    ]
    expect(profileSteps([lines])[0]?.machines).toEqual([
      {
        ...coder,
        attempts: 4,
        withoutMeasure: { cpuMs: 0, peakMemoryBytes: 1 },
        cpuMs: { median: 200, max: 400 },
        peakMemoryBytes: { median: 20, max: 30 },
      },
      {
        ...local,
        attempts: 2,
        withoutMeasure: { cpuMs: 2, peakMemoryBytes: 0 },
        peakMemoryBytes: { median: 5000, max: 7000 },
      },
    ])
  })

  it('never merges the figures of two groups that share all but one of runner, platform and method', () => {
    const machine = { runner: 'local', platform: 'linux', method: 'pss-smaps' }
    const lines = [
      { ...machine },
      { ...machine, runner: 'coder' },
      { ...machine, platform: 'macos' },
      { ...machine, method: 'footprint' },
    ].map((one, index) =>
      result(
        { step: 'implement', attempt: index + 1, outcome: passed },
        usage(1, { cpuMs: (index + 1) * 100, machine: one }),
      ),
    )
    expect(
      profileSteps([lines])[0]?.machines.map(({ runner, platform, method, attempts, cpuMs }) => [
        `${runner}/${platform}/${method}`,
        attempts,
        cpuMs,
      ]),
    ).toEqual([
      ['coder/linux/pss-smaps', 1, { median: 200, max: 200 }],
      ['local/linux/footprint', 1, { median: 400, max: 400 }],
      ['local/linux/pss-smaps', 1, { median: 100, max: 100 }],
      ['local/macos/pss-smaps', 1, { median: 300, max: 300 }],
    ])
  })

  it('counts the attempts whose record holds no machine usage in withoutMachine, and leaves the duration figures as they were', () => {
    const lines: RecordLine[] = [
      result({ step: 'implement', attempt: 1, outcome: failed }, usage(3000)),
      { kind: 'crash', step: StepId.parse('implement'), attempt: 2, error: 'died' },
      result(
        { step: 'implement', attempt: 3, outcome: passed },
        usage(1000, { cpuMs: 50, machine: { runner: 'local', platform: 'linux', method: 'pss-smaps' } }),
      ),
    ]
    expect(profileSteps([lines])[0]).toMatchObject({
      attempts: 3,
      medianMs: 1000,
      totalMs: 4000,
      withoutUsage: 1,
      withoutMachine: 2,
      machines: [{ attempts: 1, withoutMeasure: { cpuMs: 0, peakMemoryBytes: 1 }, cpuMs: { median: 50, max: 50 } }],
    })
  })

  it('digests a record made before machine usage was measured, every attempt without machine usage', () => {
    const lines = [1, 2].map((attempt) =>
      result({ step: 'implement', attempt, outcome: passed }, usage(attempt * 1000, { costUsd: 1 })),
    )
    expect(profileSteps([lines])[0]).toMatchObject({ attempts: 2, withoutUsage: 0, machines: [], withoutMachine: 2 })
  })
})
