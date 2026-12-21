import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { api, IDENTITY, setUpViewer, telemetry, trace, writtenRun } from '../helpers.ts'

setUpViewer()

describe('the viewer API', () => {
  it('names the feature by the slug its feature branch carries, and each ticket by its title', async () => {
    const run = telemetry.start({ ...IDENTITY, feature: FeatureName.parse('102') })
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
    })
    trace(run, {
      at: '2026-10-28T09:01:00.000Z',
      type: 'tickets',
      tickets: [
        { id: '01', title: 'The block event', dependsOn: [] },
        { id: '02', dependsOn: ['01'] },
      ],
    })
    trace(run, {
      at: '2026-10-28T09:02:00.000Z',
      type: 'step.start',
      where: '102-01',
      attemptId: '102-01/01-implement-1',
      supervisor: 'none',
      step: 'implement',
      ticket: '01',
      attempt: 1,
      request: {
        feature: '102',
        ticket: '01',
        step: 'implement',
        skill: 'implement',
        handoff: 'implement',
        attempt: 1,
        branch: 'ticket/102-01',
        baseBranch: 'feat/102-block-ticket-by-hand',
        featureBranch: 'feat/102-block-ticket-by-hand',
      },
    })
    trace(run, {
      at: '2026-10-28T09:03:00.000Z',
      type: 'state',
      actor: 'ticket-02',
      paths: 'implement',
      view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toMatchObject([
      {
        feature: '102',
        slug: 'block-ticket-by-hand',
        actors: [{ actor: 'ticket-01', title: 'The block event' }, { actor: 'ticket-02' }],
      },
    ])
  })

  it('lists the feature’s steps with how each one’s last attempt went, and its tickets', async () => {
    const run = telemetry.start(IDENTITY)
    const step = (
      at: string,
      {
        type,
        name,
        attempt,
        rest = {},
      }: { type: 'step.start' | 'step.end'; name: string; attempt: number; rest?: object },
    ) => ({
      at,
      type,
      where: 'invoices',
      attemptId: `invoices/01-${name}-${attempt}`,
      supervisor: 'none',
      step: name,
      attempt,
      request: {
        feature: 'invoices',
        step: name,
        skill: name,
        handoff: name,
        attempt,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
      ...rest,
    })
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: { upstream: { start: 'plan', steps: { plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } } },
    })
    trace(run, step('2026-10-28T09:01:00.000Z', { type: 'step.start', name: 'plan', attempt: 1 }))
    trace(
      run,
      step('2026-10-28T09:02:00.000Z', {
        type: 'step.end',
        name: 'plan',
        attempt: 1,
        rest: { outcome: { result: 'failed', openQuestions: [] } },
      }),
    )
    trace(run, step('2026-10-28T09:03:00.000Z', { type: 'step.start', name: 'plan', attempt: 2 }))
    trace(
      run,
      step('2026-10-28T09:04:00.000Z', {
        type: 'step.end',
        name: 'plan',
        attempt: 2,
        rest: { outcome: { result: 'passed', openQuestions: [] } },
      }),
    )
    trace(run, step('2026-10-28T09:05:00.000Z', { type: 'step.start', name: 'tickets', attempt: 1 }))
    trace(run, {
      at: '2026-10-28T09:06:00.000Z',
      type: 'tickets',
      tickets: [
        { id: '01', title: 'The invoice', dependsOn: [] },
        { id: '02', dependsOn: ['01'] },
      ],
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toEqual([
      expect.objectContaining({
        steps: [
          { step: 'plan', status: 'passed', lastAttempt: { run: run.run, id: 'invoices/01-plan-2' } },
          { step: 'tickets', status: 'running', lastAttempt: { run: run.run, id: 'invoices/01-tickets-1' } },
        ],
        tickets: [{ id: '01', title: 'The invoice' }, { id: '02' }],
        updatedAt: expect.any(String),
      }),
    ])
  })

  it('lists the steps only a failure leads to after the main path of the upstream', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {
        upstream: {
          start: 'plan',
          steps: {
            salvage: { onPass: 'tickets' },
            plan: { onPass: 'tickets', onFail: 'salvage' },
            tickets: { onPass: 'DELIVER' },
          },
        },
      },
      feature: 'invoices',
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toEqual([
      expect.objectContaining({ steps: [{ step: 'plan' }, { step: 'tickets' }, { step: 'salvage' }] }),
    ])
  })

  it('lists a declared tickets step once in the feature’s steps', async () => {
    const run = telemetry.start(IDENTITY)
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'bugfix',
      pipeline: {
        upstream: {
          start: 'plan',
          steps: {
            plan: { onPass: 'tickets' },
            tickets: { skill: 'bugfix-tickets', onPass: 'DELIVER' },
          },
        },
      },
      feature: 'invoices',
    })
    trace(run, {
      at: '2026-10-28T09:01:00.000Z',
      type: 'step.start',
      where: 'invoices',
      attemptId: 'invoices/01-tickets-1',
      supervisor: 'none',
      step: 'tickets',
      attempt: 1,
      request: {
        feature: 'invoices',
        step: 'tickets',
        skill: 'bugfix-tickets',
        handoff: 'tickets',
        attempt: 1,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toEqual([
      expect.objectContaining({
        steps: [
          { step: 'plan' },
          { step: 'tickets', status: 'running', lastAttempt: { run: run.run, id: 'invoices/01-tickets-1' } },
        ],
      }),
    ])
  })

  it('gives each ticket its last attempt in the run', async () => {
    const run = telemetry.start(IDENTITY)
    const start = (at: string, { name, attempt }: { name: string; attempt: number }) => ({
      at,
      type: 'step.start',
      where: 'ticket-01',
      attemptId: `ticket-01/0${attempt}-${name}-${attempt}`,
      supervisor: 'none',
      ticket: '01',
      step: name,
      attempt,
      request: {
        feature: 'invoices',
        step: name,
        skill: name,
        handoff: name,
        attempt,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
    })
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
    })
    trace(run, {
      at: '2026-10-28T09:01:00.000Z',
      type: 'tickets',
      tickets: [
        { id: '01', dependsOn: [] },
        { id: '02', dependsOn: [] },
      ],
    })
    trace(run, start('2026-10-28T09:02:00.000Z', { name: 'implement', attempt: 1 }))
    trace(run, start('2026-10-28T09:03:00.000Z', { name: 'review', attempt: 2 }))

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toEqual([
      expect.objectContaining({
        tickets: [{ id: '01', lastAttempt: { run: run.run, id: 'ticket-01/02-review-2' } }, { id: '02' }],
      }),
    ])
  })

  it('lists the open step of a run that stopped as crashed', async () => {
    writtenRun('20261028-090000', {
      events: [
        {
          at: '2026-10-28T09:00:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {
            upstream: { start: 'plan', steps: { plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } },
          },
        },
        {
          at: '2026-10-28T09:01:00.000Z',
          type: 'step.start',
          where: 'invoices',
          attemptId: 'invoices/01-plan-1',
          supervisor: 'none',
          step: 'plan',
          attempt: 1,
          request: {
            feature: 'invoices',
            step: 'plan',
            skill: 'plan',
            handoff: 'plan',
            attempt: 1,
            branch: 'feat/x',
            baseBranch: 'main',
          },
        },
      ],
      updatedAt: new Date(Date.now() - 60 * 60_000),
    })

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toMatchObject([
      { status: 'interrupted', steps: [{ step: 'plan', status: 'crashed' }, { step: 'tickets' }] },
    ])
  })
})
