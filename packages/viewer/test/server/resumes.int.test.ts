import { FeatureName } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { api, apiDrivenBy, IDENTITY, listedRuns, setUpViewer, writtenRun } from '#viewer/test/helpers.ts'

setUpViewer()

describe('the viewer API', () => {
  it('links a resumed run to the earlier run of its feature, both ways, and not to another feature’s run', async () => {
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
      identity: { startedAt: '2026-10-28T09:00:00.000Z' },
    })
    writtenRun('20261028-093000', {
      events: [
        {
          at: '2026-10-28T09:30:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {},
        },
      ],
      updatedAt: hourAgo,
      identity: { feature: FeatureName.parse('payroll'), startedAt: '2026-10-28T09:30:00.000Z' },
    })
    writtenRun('20261028-100000', {
      events: [
        {
          at: '2026-10-28T10:00:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {},
        },
        { at: '2026-10-28T11:00:00.000Z', type: 'run.end', status: 'done', waiting: [], done: [] },
      ],
      updatedAt: hourAgo,
      identity: { command: 'resume', startedAt: '2026-10-28T10:00:00.000Z' },
    })

    const runs = await listedRuns(await api())

    expect(runs).toEqual([
      {
        id: '20261028-100000',
        feature: 'invoices',
        command: 'resume',
        status: 'done',
        startedAt: '2026-10-28T10:00:00.000Z',
        resumes: '20261028-090000',
        actors: [],
      },
      {
        id: '20261028-093000',
        feature: 'payroll',
        command: 'run',
        status: 'interrupted',
        startedAt: '2026-10-28T09:30:00.000Z',
        actors: [],
      },
      {
        id: '20261028-090000',
        feature: 'invoices',
        command: 'run',
        status: 'interrupted',
        startedAt: '2026-10-28T09:00:00.000Z',
        resumedBy: '20261028-100000',
        actors: [],
      },
    ])
  })

  it('links a resume to the earlier run, never to a block run of its feature, which is not listed', async () => {
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    const pipeline = (at: string) => ({ at, type: 'run.pipeline', pipelineName: 'default', pipeline: {} })
    writtenRun('20261028-090000', {
      events: [pipeline('2026-10-28T09:00:00.000Z')],
      updatedAt: hourAgo,
      identity: {
        startedAt: '2026-10-28T09:00:00.000Z',
      },
    })
    writtenRun('20261028-093000', {
      events: [],
      updatedAt: hourAgo,
      identity: { command: 'block', startedAt: '2026-10-28T09:30:00.000Z' },
    })
    writtenRun('20261028-100000', {
      events: [pipeline('2026-10-28T10:00:00.000Z')],
      updatedAt: hourAgo,
      identity: {
        command: 'resume',
        startedAt: '2026-10-28T10:00:00.000Z',
      },
    })

    const runs = await listedRuns(await api())

    expect(runs).toMatchObject([
      { id: '20261028-100000', resumes: '20261028-090000' },
      { id: '20261028-090000', resumedBy: '20261028-100000' },
    ])
    expect(runs).toHaveLength(2)
  })

  it('chains successive resumes of a feature, and skips a run refused before it traced its pipeline', async () => {
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    const pipeline = (at: string) => ({ at, type: 'run.pipeline', pipelineName: 'default', pipeline: {} })
    writtenRun('20261028-090000', {
      events: [pipeline('2026-10-28T09:00:00.000Z')],
      updatedAt: hourAgo,
      identity: {
        startedAt: '2026-10-28T09:00:00.000Z',
      },
    })
    writtenRun('20261028-093000', {
      events: [],
      updatedAt: hourAgo,
      identity: { startedAt: '2026-10-28T09:30:00.000Z' },
    })
    writtenRun('20261028-100000', {
      events: [pipeline('2026-10-28T10:00:00.000Z')],
      updatedAt: hourAgo,
      identity: {
        command: 'resume',
        startedAt: '2026-10-28T10:00:00.000Z',
      },
    })
    writtenRun('20261028-110000', {
      events: [pipeline('2026-10-28T11:00:00.000Z')],
      updatedAt: hourAgo,
      identity: {
        command: 'resume',
        startedAt: '2026-10-28T11:00:00.000Z',
      },
    })

    const runs = await listedRuns(await api())

    expect(runs).toMatchObject([
      { id: '20261028-110000', resumes: '20261028-100000' },
      { id: '20261028-100000', resumes: '20261028-090000', resumedBy: '20261028-110000' },
      { id: '20261028-093000' },
      { id: '20261028-090000', resumedBy: '20261028-100000' },
    ])
    expect(runs[2]).not.toHaveProperty('resumes')
    expect(runs[2]).not.toHaveProperty('resumedBy')
  })

  it('supersedes a preparing run with a later resume, and never links a silent run that traced nothing', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    const sixteenMinutesAgo = new Date(Date.now() - 16 * 60_000)
    writtenRun('20261028-090000', {
      events: [],
      updatedAt: sixteenMinutesAgo,
      identity: { startedAt: '2026-10-28T09:00:00.000Z' },
    })
    writtenRun('20261028-093000', {
      events: [],
      updatedAt: minuteAgo,
      identity: { startedAt: '2026-10-28T09:30:00.000Z', pid: process.pid },
    })
    writtenRun('20261028-100000', {
      events: [],
      updatedAt: minuteAgo,
      identity: {
        command: 'resume',
        startedAt: '2026-10-28T10:00:00.000Z',
        pid: process.pid,
      },
    })

    const runs = await listedRuns(await apiDrivenBy({ feature: IDENTITY.feature, pid: process.pid }))

    expect(runs).toMatchObject([
      { id: '20261028-100000', status: 'preparing', resumes: '20261028-093000' },
      { id: '20261028-093000', status: 'interrupted', resumedBy: '20261028-100000' },
      { id: '20261028-090000', status: 'interrupted' },
    ])
    expect(runs[2]).not.toHaveProperty('resumedBy')
  })

  it('lists a recent run whose process is gone as interrupted, and links a resume past it', async () => {
    const minuteAgo = new Date(Date.now() - 60_000)
    const pipeline = { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }
    writtenRun('20261028-090000', {
      events: [pipeline],
      updatedAt: minuteAgo,
      identity: { startedAt: '2026-10-28T09:00:00.000Z' },
    })
    writtenRun('20261028-093000', {
      events: [],
      updatedAt: minuteAgo,
      identity: { startedAt: '2026-10-28T09:30:00.000Z', pid: 2 ** 22 + 1 },
    })
    writtenRun('20261028-100000', {
      events: [],
      updatedAt: minuteAgo,
      identity: {
        command: 'resume',
        startedAt: '2026-10-28T10:00:00.000Z',
        pid: process.pid,
      },
    })

    const runs = await listedRuns(await apiDrivenBy({ feature: IDENTITY.feature, pid: process.pid }))

    expect(runs).toMatchObject([
      { id: '20261028-100000', status: 'preparing', resumes: '20261028-090000' },
      { id: '20261028-093000', status: 'interrupted' },
      { id: '20261028-090000', status: 'interrupted', resumedBy: '20261028-100000' },
    ])
    expect(runs[1]).not.toHaveProperty('resumedBy')
  })

  it('does not link a resume refused before it traced its pipeline', async () => {
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    writtenRun('20261028-090000', {
      events: [{ at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }],
      updatedAt: hourAgo,
      identity: { startedAt: '2026-10-28T09:00:00.000Z' },
    })
    writtenRun('20261028-100000', {
      events: [],
      updatedAt: hourAgo,
      identity: { command: 'resume', startedAt: '2026-10-28T10:00:00.000Z' },
    })

    const runs = await listedRuns(await api())

    expect(runs).toMatchObject([{ id: '20261028-100000' }, { id: '20261028-090000' }])
    expect(runs[0]).not.toHaveProperty('resumes')
    expect(runs[1]).not.toHaveProperty('resumedBy')
  })

  it('lists a run that another run resumed as interrupted, though it was written a minute ago', async () => {
    writtenRun('20261028-090000', {
      events: [
        {
          at: '2026-10-28T09:00:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {},
        },
      ],
      updatedAt: new Date(Date.now() - 60_000),
      identity: { startedAt: '2026-10-28T09:00:00.000Z' },
    })
    writtenRun('20261028-100000', {
      events: [
        {
          at: '2026-10-28T10:00:00.000Z',
          type: 'run.pipeline',
          pipelineName: 'default',
          pipeline: {},
        },
      ],
      updatedAt: new Date(Date.now() - 1000),
      identity: { command: 'resume', startedAt: '2026-10-28T10:00:00.000Z' },
    })

    const runs = await listedRuns(await api())

    expect(runs).toEqual([
      {
        id: '20261028-100000',
        feature: 'invoices',
        command: 'resume',
        status: 'running',
        startedAt: '2026-10-28T10:00:00.000Z',
        resumes: '20261028-090000',
        actors: [],
      },
      {
        id: '20261028-090000',
        feature: 'invoices',
        command: 'run',
        status: 'interrupted',
        startedAt: '2026-10-28T09:00:00.000Z',
        resumedBy: '20261028-100000',
        actors: [],
      },
    ])
  })
})
