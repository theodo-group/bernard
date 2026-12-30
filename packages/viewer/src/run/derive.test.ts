import { AttemptId, BranchName, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import { deliveryGraphs, downstreamGraph, upstreamGraph } from '@bernard/contracts/pipeline/pipeline'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { laneOf } from '@bernard/telemetry/runs/lanes'
import { aPipeline, MERGED_DELIVERY, REVIEWED_UPSTREAM } from '@bernard/testing/feature'
import { PAST_TRACES } from '@bernard/testing/past-traces'
import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { deriveRun, featureGraphs, graphLayout, type RunTrace, reasonOf, supervisorLabel } from './derive.ts'
import { isInLane, laneLabel } from './lanes.ts'
import type { TraceEvent } from './trace.ts'

const at = '2026-01-01T00:00:00.000Z'

describe('a ticket blocked by a human', () => {
  const waiting = [
    'ticket 02  implement blocked by a human: wait for the API key',
    '           bernard resume invoices --ticket 02 --retry',
  ]
  const events: TraceEvent[] = [
    {
      type: 'state',
      at,
      actor: 'ticket-02',
      paths: 'BLOCK',
      view: { state: 'waiting', step: 'BLOCK', on: 'retry', reason: 'wait for the API key' },
    },
    { type: 'run.end', at, status: 'stalled', waiting, done: [] },
  ]

  it('is a blocked lane in the warning tone', () => {
    const view = deriveRun([{ run: 'run-1', events }])
    expect(view.actors['ticket-02']).toEqual(['BLOCK'])
    const lane = laneOf(view.views['ticket-02'] ?? { state: 'tracking' })
    expect(lane).toEqual({ tone: 'blocked', step: 'BLOCK' })
    expect(lane && laneLabel(lane, i18n.getFixedT('en'))).toBe('blocked')
  })

  it('shows the reason and the retry command in the waiting lines', () => {
    const view = deriveRun([{ run: 'run-1', events }])
    expect(view.end?.status).toBe('stalled')
    expect(view.end?.waiting.join('\n')).toContain('blocked by a human: wait for the API key')
    expect(view.end?.waiting.join('\n')).toContain('bernard resume invoices --ticket 02 --retry')
  })
})

const step = StepId.parse('validate')
const request = {
  feature: FeatureName.parse('f'),
  step,
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse('validate'),
  attempt: 1,
  branch: BranchName.parse('b'),
  baseBranch: BranchName.parse('main'),
}
const traceEndingOn = (model?: string): RunTrace => ({
  run: 'r',
  events: [
    {
      type: 'step.start',
      at: '2026-01-01T00:00:00Z',
      where: 'w',
      step,
      attempt: 1,
      request,
      attemptId: AttemptId.parse('w/01'),
      model,
      supervisor: 'none',
    },
    {
      type: 'step.end',
      at: '2026-01-01T00:01:00Z',
      where: 'w',
      step,
      attempt: 1,
      request,
      outcome: { result: 'passed', decisions: [] },
      model,
    },
  ],
})

describe('the attempts of a run', () => {
  it('shows a running view for a ticket only a step start shows, and keeps the view a state gave', () => {
    const start = traceEndingOn().events[0]
    if (start?.type !== 'step.start') {
      throw new Error('expected a step.start')
    }
    const ticket = TicketId.parse('01')
    const waiting = { state: 'waiting', step, on: 'retry' } as const
    const view = deriveRun([
      {
        run: 'r',
        events: [
          { ...start, ticket },
          { type: 'state', at, actor: 'ticket-02', paths: 'validate.failed', view: waiting },
          { ...start, ticket: TicketId.parse('02') },
        ],
      },
    ])
    expect(view.views).toEqual({
      'ticket-01': { state: 'running', step, attempt: 1, crashes: 0 },
      'ticket-02': waiting,
    })
  })

  it('gives the attempt the parallel step its request names it a lane of', () => {
    const start = traceEndingOn().events[0]
    if (start?.type !== 'step.start') {
      throw new Error('expected a step.start')
    }
    const lane = { ...start, request: { ...request, laneOf: StepId.parse('checks') } }
    expect(deriveRun([{ run: 'r', events: [lane] }]).attempts[0]?.laneOf).toBe('checks')
  })

  it('gives the attempt the model its step ended with', () => {
    expect(deriveRun([traceEndingOn('haiku')]).attempts[0]?.model).toBe('haiku')
  })

  it('gives a running attempt the model its step started with', () => {
    const started = traceEndingOn('haiku')
    const attempt = deriveRun([{ ...started, events: started.events.slice(0, 1) }]).attempts[0]
    expect(attempt).toMatchObject({ status: 'running', model: 'haiku' })
  })

  it('gives each attempt its supervisor, and marks the one a resumed run rejoined', () => {
    const started = traceEndingOn('haiku')
    const [first] = started.events
    const rejoined: TraceEvent[] =
      first?.type === 'step.start' ? [{ ...first, supervisor: 'tmux', rejoined: true }, ...started.events.slice(1)] : []
    const [attached] = deriveRun([started]).attempts
    const [followed] = deriveRun([{ ...started, events: rejoined }]).attempts
    expect(attached).toMatchObject({ supervisor: 'none', rejoined: false })
    expect(followed).toMatchObject({ supervisor: 'tmux', rejoined: true })
  })

  it.each([
    { language: 'en', attached: 'attached' },
    { language: 'fr', attached: 'attaché' },
  ])(
    'labels an attempt run attached as $attached in $language, and any other by its supervisor',
    ({ language, attached }) => {
      const t = i18n.getFixedT(language)
      expect([supervisorLabel({ supervisor: 'none' }, t), supervisorLabel({ supervisor: 'tmux' }, t)]).toEqual([
        attached,
        'tmux',
      ])
    },
  )

  it('records an attempt a resumed run left open as stopped in the session, in no language', () => {
    const started = traceEndingOn('haiku')
    const [left] = deriveRun([
      { ...started, events: started.events.slice(0, 1) },
      { run: 'r-2', events: [] },
    ]).attempts
    expect(left).toMatchObject({ status: 'crashed', left: true })
    expect(left?.error).toBeUndefined()
  })

  it.each([
    { language: 'en', error: 'the run stopped during the session' },
    { language: 'fr', error: 'le run s’est arrêté pendant la session' },
  ])('says an attempt a resumed run left open stopped in the session, in $language', ({ language, error }) => {
    const started = traceEndingOn('haiku')
    const [left] = deriveRun([
      { ...started, events: started.events.slice(0, 1) },
      { run: 'r-2', events: [] },
    ]).attempts
    expect(left && reasonOf(left, i18n.getFixedT(language))).toBe(error)
  })

  it.each([
    { language: 'en', reason: 'sent by validate (checks-red), review (failed)' },
    { language: 'fr', reason: 'envoyé par validate (checks-red), review (failed)' },
  ])('says which failures sent a ticket to an attempt, in $language', ({ language, reason }) => {
    const [attempt] = deriveRun([traceEndingOn(undefined)]).attempts
    const failures = [
      { step: { id: StepId.parse('validate'), attempt: 1 }, class: 'checks-red' },
      { step: { id: StepId.parse('review'), attempt: 2 } },
    ]
    const said = attempt && reasonOf({ ...attempt, outcome: undefined, failures }, i18n.getFixedT(language))
    expect(said).toBe(reason)
  })

  it('leaves the model out for a step on the session’s default', () => {
    const attempt = deriveRun([traceEndingOn(undefined)]).attempts[0]
    expect(attempt).toMatchObject({ status: 'passed', endedAt: '2026-01-01T00:01:00Z' })
    expect(attempt?.model).toBeUndefined()
  })

  it('derives a command attempt with its kind and exit code', () => {
    const lint = StepId.parse('lint')
    const { prompt: _prompt, subagents: _subagents, handoff: _handoff, ...base } = request
    const commandRequest = { ...base, step: lint, command: 'pnpm lint', timeout: 120_000 }
    const attempt = deriveRun([
      {
        run: 'r',
        events: [
          {
            type: 'step.start',
            at,
            where: 'w',
            step: lint,
            attempt: 1,
            request: commandRequest,
            attemptId: AttemptId.parse('w/02-lint-1'),
            supervisor: 'none',
          },
          {
            type: 'step.end',
            at: '2026-01-01T00:00:05.000Z',
            where: 'w',
            step: lint,
            attempt: 1,
            request: commandRequest,
            outcome: { result: 'failed', decisions: [] },
            usage: { durationMs: 5000 },
            exitCode: 1,
          },
        ],
      },
    ]).attempts[0]
    expect(attempt).toMatchObject({ kind: 'command', status: 'failed', exitCode: 1, model: undefined })
  })

  it('derives an AI attempt as an agent attempt', () => {
    expect(deriveRun([traceEndingOn('haiku')]).attempts[0]).toMatchObject({ kind: 'agent' })
    expect(deriveRun([traceEndingOn('haiku')]).attempts[0]?.exitCode).toBeUndefined()
  })
})

const graph = (graphs: ReturnType<typeof deliveryGraphs>) => {
  const found = graphs.ticket
  if (found === undefined) {
    throw new Error('no ticket graph')
  }
  return found
}

describe('a ticket graph with a parallel step', () => {
  const delivery = deliveryGraphs(
    aPipeline({
      delivery: {
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { prompt: 'Do the step.', onPass: 'checks' },
              checks: { parallel: ['validate', 'code-review'], onPass: 'report', onFail: 'rescue' },
              validate: { prompt: 'Validate.' },
              'code-review': { prompt: 'Review.' },
              report: { prompt: 'Do the step.', onPass: 'DONE' },
              rescue: { prompt: 'Do the step.', onPass: 'checks' },
            },
          },
        },
      },
    }).delivery,
  )

  it('draws its lanes inside the parallel step, and none as a detour', () => {
    expect(graphLayout(graph(delivery))).toEqual({
      path: ['implement', 'checks', 'report'],
      lanes: { checks: ['validate', 'code-review'] },
      detours: ['rescue'],
    })
  })

  it('is in a lane while the actor’s path goes through it', () => {
    const paths = ['checks.validate.validate.running', 'checks.code-review.PASSED']
    expect(isInLane(paths, { parallelStep: 'checks', lane: 'validate' })).toBe(true)
    expect(isInLane(paths, { parallelStep: 'checks', lane: 'code-review' })).toBe(true)
    expect(isInLane(['checks.validate.validate.running'], { parallelStep: 'checks', lane: 'code-review' })).toBe(false)
    expect(isInLane(['validate.running'], { parallelStep: 'checks', lane: 'validate' })).toBe(false)
  })
})

describe('an upstream graph', () => {
  const upstreamOf = (upstream: object) => upstreamGraph(aPipeline({ upstream }))

  it('draws the main path to tickets, with no detour', () => {
    expect(graphLayout(upstreamOf(REVIEWED_UPSTREAM))).toEqual({
      path: ['research', 'spec', 'spec-review', 'plan', 'tickets'],
      lanes: {},
      detours: [],
    })
  })

  it('draws a step only a gate sends back to as a detour, after the main path', () => {
    const upstream = upstreamOf({
      start: 'plan',
      steps: {
        plan: { prompt: 'Do the step.', onPass: 'review' },
        review: { gate: true, onPass: 'tickets', onChanges: 'rework' },
        rework: { prompt: 'Do the step.', onPass: 'review' },
        tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
      },
    })
    expect(graphLayout(upstream)).toEqual({ path: ['plan', 'review', 'tickets'], lanes: {}, detours: ['rework'] })
  })

  it('draws a step only a failure leads to as a detour', () => {
    const upstream = upstreamOf({
      start: 'audit',
      steps: {
        audit: { command: 'pnpm audit', onPass: 'tickets', onFail: 'fix' },
        fix: { prompt: 'Do the step.', onPass: 'audit' },
        tickets: { prompt: 'Do the step.', onPass: 'DELIVER' },
      },
    })
    expect(graphLayout(upstream)).toEqual({ path: ['audit', 'tickets'], lanes: {}, detours: ['fix'] })
  })

  it('draws a declared tickets step once, and ends the main path at DELIVER', () => {
    const upstream = upstreamOf({
      start: 'scope',
      steps: {
        scope: { command: 'pnpm scope', onPass: 'tickets' },
        tickets: { command: 'pnpm split', onPass: 'DELIVER' },
      },
    })
    const { path, detours } = graphLayout(upstream)
    expect(path).toEqual(['scope', 'tickets'])
    expect(detours).toEqual([])
  })
})

describe('the downstream graph of a feature', () => {
  it('is drawn from its first step to the ending, the segment’s steps named by their call, its ci-fix a detour', () => {
    expect(graphLayout(downstreamGraph(aPipeline()))).toEqual({
      path: ['sync--pull', 'ready-for-review--describe', 'ready-for-review--publish'],
      lanes: {},
      detours: ['sync--prepare', 'ready-for-review--ci-fix'],
    })
  })

  it('is the one the pipeline declares', () => {
    const pipeline = aPipeline({
      downstream: { start: 'merge', steps: { merge: { segment: 'merge', exits: { merged: 'DONE' } } } },
    })
    expect(graphLayout(downstreamGraph(pipeline)).path).toEqual(['merge--prepare', 'merge--land'])
  })
})

describe('the graphs of the feature lane', () => {
  it('draw an upstream with no tickets step to its ending, with no tickets step, no DELIVER and no downstream', () => {
    const pipeline = aPipeline({
      delivery: MERGED_DELIVERY,
      upstream: {
        start: 'audit',
        steps: {
          audit: { prompt: 'Do the step.', onPass: 'audit-review' },
          'audit-review': { gate: true, onPass: 'report', onChanges: 'audit' },
          report: { prompt: 'Do the step.', onPass: 'DONE' },
        },
      },
    })
    const { upstream, downstream } = featureGraphs(pipeline)
    expect(graphLayout(upstream)).toEqual({ path: ['audit', 'audit-review', 'report'], lanes: {}, detours: [] })
    expect(downstream).toBeUndefined()
  })

  it('draw an upstream with a tickets step to DELIVER, then the downstream', () => {
    const pipeline = aPipeline({ upstream: REVIEWED_UPSTREAM })
    const { upstream, downstream } = featureGraphs(pipeline)
    expect(graphLayout(upstream).path).toEqual(['research', 'spec', 'spec-review', 'plan', 'tickets'])
    expect(downstream).toEqual(downstreamGraph(pipeline))
    expect(downstream && graphLayout(downstream).path).toEqual([
      'sync--pull',
      'ready-for-review--describe',
      'ready-for-review--publish',
    ])
  })
})

describe('a run v0.1.0 wrote', () => {
  const events = (PAST_TRACES['v0.1.0'] ?? []).flatMap((line) => parseTraceLine(line) ?? [])
  const view = deriveRun([{ run: 'run-1', events }])

  it('keeps the pipeline’s name, without a pipeline today’s schema no longer reads', () => {
    expect(view.start).toMatchObject({ pipelineName: 'default', pipeline: undefined })
  })

  it('shows the attempts of the steps that ran, and the paths of its actors without their view', () => {
    expect(view.attempts.map(({ step, ticket, kind, supervisor }) => ({ step, ticket, kind, supervisor }))).toEqual([
      { step: 'plan', ticket: undefined, kind: 'agent', supervisor: undefined },
      { step: 'tickets', ticket: undefined, kind: 'agent', supervisor: undefined },
      { step: 'implement', ticket: '01', kind: 'agent', supervisor: undefined },
    ])
    expect([view.actors['ticket-01'], view.views['ticket-01']]).toEqual([['DONE'], undefined])
  })
})
