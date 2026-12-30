import { appendFileSync, rmSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { AttemptId, FeatureName } from '@bernard/contracts/ids'
import { createApi } from '@bernard/viewer/server/api'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  api,
  apiDrivenBy,
  dir,
  events,
  IDENTITY,
  listedRuns,
  listen,
  recorded,
  replaceTelemetry,
  setUpViewer,
  telemetry,
  trace,
  writtenRun,
} from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer API', () => {
  it('lists the runs, how each one stands and the feature it runs', async () => {
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    const start = {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
    }
    const identity = (feature: string) => ({
      feature: FeatureName.parse(feature),
      startedAt: '2026-10-28T09:00:00.000Z',
    })
    writtenRun('20261028-090000', {
      events: [start, { at: '2026-10-28T10:00:00.000Z', type: 'run.end', status: 'done', waiting: [], done: [] }],
      updatedAt: hourAgo,
      identity: identity('invoices'),
    })
    writtenRun('20261028-090001', { events: [start], updatedAt: hourAgo, identity: identity('payroll') })
    // Its trace has been silent for an hour, but the run wrote a minute ago, as a step's session output does.
    writtenRun('20261028-090002', {
      events: [start],
      updatedAt: new Date(Date.now() - 60_000),
      identity: identity('expenses'),
    })

    const runs = await listedRuns(await api())

    expect(runs).toEqual([
      {
        id: '20261028-090002',
        feature: 'expenses',
        command: 'run',
        status: 'running',
        startedAt: '2026-10-28T09:00:00.000Z',
        actors: [],
      },
      {
        id: '20261028-090001',
        feature: 'payroll',
        command: 'run',
        status: 'interrupted',
        startedAt: '2026-10-28T09:00:00.000Z',
        actors: [],
      },
      {
        id: '20261028-090000',
        feature: 'invoices',
        command: 'run',
        status: 'done',
        startedAt: '2026-10-28T09:00:00.000Z',
        actors: [],
      },
    ])
  })

  it('asks the run host only for the features of runs that have not ended nor fallen silent', async () => {
    const asked: string[][] = []
    const start = { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }
    const identity = (feature: string) => ({ feature: FeatureName.parse(feature), startedAt: start.at })
    writtenRun('20261028-090000', {
      events: [start, { at: start.at, type: 'run.end', status: 'done', waiting: [], done: [] }],
      updatedAt: new Date(Date.now() - 60_000),
      identity: identity('invoices'),
    })
    writtenRun('20261028-090001', {
      events: [start],
      updatedAt: new Date(Date.now() - 60 * 60_000),
      identity: identity('payroll'),
    })
    writtenRun('20261028-090002', {
      events: [start],
      updatedAt: new Date(Date.now() - 60_000),
      identity: identity('expenses'),
    })
    const url = await api({
      ...recorded().actions,
      driven: async (open) => {
        asked.push(open)
        return []
      },
    })

    await listedRuns(url)

    expect(asked).toEqual([['expenses']])
  })

  it('lists a run that wrote its failure as failed, not as interrupted, though it has been silent since', async () => {
    writtenRun('20261028-090000', {
      events: [
        {
          at: '2026-10-28T09:00:01.000Z',
          type: 'run.end',
          status: 'failed',
          waiting: [],
          done: [],
          error: 'records not replayed to the end: 04',
        },
      ],
      updatedAt: new Date(Date.now() - 60 * 60_000),
      identity: { feature: FeatureName.parse('invoices'), startedAt: '2026-10-28T09:00:00.000Z' },
    })

    expect(await listedRuns(await api())).toEqual([expect.objectContaining({ status: 'failed' })])
  })

  it('lists a run from its identity as preparing, running once it traces its pipeline, and what ends it', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    const pipeline = { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }
    const end = { at: '2026-10-28T10:00:00.000Z', type: 'run.end', status: 'done', waiting: [], done: [] }
    const identity = (feature: string) => ({ feature: FeatureName.parse(feature) })
    writtenRun('20261028-090000', {
      events: [],
      updatedAt: minuteAgo,
      identity: { ...identity('preparing'), pid: 4343 },
    })
    writtenRun('20261028-090004', { events: [], updatedAt: minuteAgo, identity: { ...identity('refused'), pid: 4344 } })
    writtenRun('20261028-090001', { events: [pipeline], updatedAt: minuteAgo, identity: identity('running') })
    writtenRun('20261028-090002', { events: [], updatedAt: hourAgo, identity: identity('silent') })
    writtenRun('20261028-090003', { events: [end], updatedAt: minuteAgo, identity: identity('ended') })
    rmSync(join(dir, 'runs', '20261028-090000', 'events.jsonl'))

    const runs = await listedRuns(await apiDrivenBy({ feature: 'preparing', pid: 4343 }))

    expect(runs.map((run) => z.looseObject({ feature: z.string(), status: z.string() }).parse(run))).toMatchObject([
      { feature: 'refused', status: 'interrupted' },
      { feature: 'ended', status: 'done' },
      { feature: 'silent', status: 'interrupted' },
      { feature: 'running', status: 'running' },
      { feature: 'preparing', status: 'preparing' },
    ])
  })

  it('does not list a block run, and answers its trace by id', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    writtenRun('20261028-090000', { events: [], updatedAt: minuteAgo, identity: { command: 'block' } })
    writtenRun('20261028-090001', {
      events: [],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll') },
    })
    const url = await api()

    const runs = await listedRuns(url)

    expect(runs).toMatchObject([{ id: '20261028-090001' }])
    expect(runs).toHaveLength(1)
    expect((await fetch(`${url}/api/runs/20261028-090000/trace`)).status).toBe(200)
  })

  it('gives a run the last environment event of its trace', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    const environment = (at: string, { action, extra = {} }: { action: string; extra?: object }) => ({
      at,
      type: 'environment',
      where: '262-plan',
      action,
      ...extra,
    })
    writtenRun('20261028-090000', {
      events: [
        environment('2026-10-28T09:00:00.000Z', { action: 'create' }),
        environment('2026-10-28T09:01:00.000Z', { action: 'wait', extra: { waited: 1.5 } }),
        environment('2026-10-28T09:02:00.000Z', { action: 'create', extra: { error: 'no port free' } }),
      ],
      updatedAt: minuteAgo,
    })
    writtenRun('20261028-090001', {
      events: [],
      updatedAt: minuteAgo,
      identity: { feature: FeatureName.parse('payroll') },
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs[0]).not.toHaveProperty('environment')
    expect(runs).toMatchObject([
      { id: '20261028-090001' },
      { id: '20261028-090000', environment: { where: '262-plan', action: 'create', error: 'no port free' } },
    ])
  })

  it('reads a run’s trace again once the run wrote', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
    })
    utimesSync(join(dir, 'runs', run.run), new Date(Date.now() - 1000), new Date(Date.now() - 1000))
    const url = await api()
    expect(await (await fetch(`${url}/api/runs`)).json()).toMatchObject([{ status: 'running' }])

    trace(run, { at: '2026-10-28T10:00:00.000Z', type: 'run.end', status: 'stalled', waiting: [], done: [] })

    expect(await (await fetch(`${url}/api/runs`)).json()).toMatchObject([{ status: 'stalled' }])
  })

  it('reads a run’s trace again once its end was written by hand', async () => {
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    writtenRun('20261028-090000', {
      events: [
        {
          at: '2026-10-28T09:00:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {},
        },
      ],
      updatedAt: hourAgo,
    })
    const url = await api()
    expect(await (await fetch(`${url}/api/runs`)).json()).toMatchObject([{ status: 'interrupted' }])

    appendFileSync(
      join(dir, 'runs', '20261028-090000', 'events.jsonl'),
      `${JSON.stringify({ at: '2026-10-28T10:00:00.000Z', type: 'run.end', status: 'done', waiting: [], done: [] })}\n`,
    )

    expect(await (await fetch(`${url}/api/runs`)).json()).toMatchObject([{ status: 'done' }])
  })

  it('streams a run’s trace and an attempt’s log, live', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, { type: 'run.pipeline' })
    const attemptLog = { kind: 'attempt-log', attempt: AttemptId.parse('invoices-01/01-implement-1') } as const
    run.append(attemptLog, 'Reading the plan')
    const url = await api()

    const [traceLines, logLines] = await Promise.all([
      events(`${url}/api/runs/${run.run}/trace`, { count: 2, onFirst: () => trace(run, { type: 'run.end' }) }),
      events(`${url}/api/runs/${run.run}/attempts/invoices-01/01-implement-1/log`, {
        count: 2,
        onFirst: () => run.append(attemptLog, 'Done'),
      }),
    ])

    expect(traceLines).toEqual(['{"type":"run.pipeline"}', '{"type":"run.end"}'])
    expect(logLines).toEqual([expect.stringMatching(/Z Reading the plan$/), expect.stringMatching(/Z Done$/)])
  })

  it('stops following a run’s trace whose request closed before the run was looked up', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, { type: 'run.pipeline' })
    const listed = Promise.withResolvers<void>()
    const looking = Promise.withResolvers<void>()
    const followed: AbortSignal[] = []
    const real = telemetry
    replaceTelemetry({
      ...real,
      runs: async () => {
        looking.resolve()
        await listed.promise
        return real.runs()
      },
      follow: (name, options) => {
        followed.push(options.signal)
        return real.follow(name, options)
      },
    })
    const middleware = createApi(telemetry)
    const closed = Promise.withResolvers<void>()
    const url = await listen((request, response) => {
      response.once('close', closed.resolve)
      middleware(request, response, () => response.end())
    })
    const left = new AbortController()

    const request = fetch(`${url}/api/runs/${run.run}/trace`, { signal: left.signal }).catch(() => undefined)
    await looking.promise
    left.abort()
    await request
    await closed.promise
    listed.resolve()

    await expect.poll(() => followed.map((signal) => signal.aborted)).toEqual([true])
  })

  it('answers a run’s trace as its lines once the run ended, and 404 for a run that does not exist', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, { type: 'run.pipeline' })
    trace(run, { type: 'run.end' })
    const url = await api()

    expect(await (await fetch(`${url}/api/runs/${run.run}/trace?ended`)).json()).toEqual([
      '{"type":"run.pipeline"}',
      '{"type":"run.end"}',
    ])
    expect((await fetch(`${url}/api/runs/20991231-000000/trace?ended`)).status).toBe(404)
  })

  it('gives a run’s machines and each actor’s latest snapshot', async () => {
    const run = telemetry.start(IDENTITY)
    const machines = { feature: { mermaid: 'stateDiagram-v2', definition: {} }, tickets: {} }
    run.machines(machines)
    run.snapshot('feature', { status: 'active', value: 'tickets', context: {} })
    run.snapshot('ticket-01', { status: 'active', value: 'implement', context: { attempt: 1 } })
    run.snapshot('ticket-01', { status: 'active', value: 'validate', context: { attempt: 1 } })
    const url = await api()

    expect(await (await fetch(`${url}/api/runs/${run.run}/machines`)).json()).toEqual(machines)
    expect(await (await fetch(`${url}/api/runs/${run.run}/snapshots`)).json()).toEqual({
      feature: { status: 'active', value: 'tickets', context: {} },
      'ticket-01': { status: 'active', value: 'validate', context: { attempt: 1 } },
    })
  })

  it('answers 404 for a run or machines that do not exist, and an attempt no run could have', async () => {
    const run = telemetry.start(IDENTITY)
    const url = await api()

    expect((await fetch(`${url}/api/runs/20991231-000000/trace`)).status).toBe(404)
    expect((await fetch(`${url}/api/runs/${run.run}/attempts/.hidden/01-implement-1/log`)).status).toBe(404)
    expect((await fetch(`${url}/api/runs/${run.run}/machines`)).status).toBe(404)
    expect((await fetch(`${url}/api/nothing`)).status).toBe(404)
    expect(await (await fetch(`${url}/runs/${run.run}`)).text()).toBe('the page')
  })
})
