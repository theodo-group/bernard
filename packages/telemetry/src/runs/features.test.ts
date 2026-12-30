import { AttemptId, FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { describe, expect, it } from 'vitest'
import { featureSummaries, latestRun, runsOfFeature } from './features.ts'
import type { ActorSummary, RunSummary } from './summary.ts'

const at = '2026-01-01T00:00:00.000Z'
const day = (n: number) => `2026-01-0${n}T00:00:00.000Z`
const plan = StepId.parse('plan')
const tickets = StepId.parse('tickets')
const runningOn = (step: string): ActorView => ({ state: 'running', step: StepId.parse(step), attempt: 1, crashes: 0 })
const failedOn = (step: string): ActorView => ({ state: 'waiting', step: StepId.parse(step), on: 'retry' })
const done: ActorView = { state: 'done' }
const actor = (name: string, { view, paths = [] }: { view: ActorView; paths?: string[] }): ActorSummary => ({
  actor: name,
  paths,
  view,
  since: at,
})

const run = (id: string, overrides: Partial<RunSummary>): RunSummary => ({
  id,
  feature: FeatureName.parse('invoices'),
  command: 'run',
  pid: 1,
  pipelineName: 'default',
  status: 'interrupted',
  startedAt: at,
  updatedAt: at,
  actors: [],
  steps: [],
  tickets: [],
  ...overrides,
})

describe('a feature resumed once', () => {
  const first = run('run-1', {
    slug: 'send-invoices',
    steps: [
      { step: plan, status: 'passed' },
      { step: tickets, status: 'passed' },
    ],
    tickets: [
      { id: TicketId.parse('01'), title: 'The invoice' },
      { id: TicketId.parse('02') },
      { id: TicketId.parse('03') },
    ],
    actors: [
      actor('ticket-01', { view: done, paths: ['DONE'] }),
      actor('ticket-02', { view: runningOn('implement'), paths: ['implement'] }),
    ],
    resumedBy: 'run-2',
  })
  const second = run('run-2', {
    status: 'stalled',
    resumes: 'run-1',
    steps: [{ step: plan }, { step: tickets }],
    tickets: first.tickets,
    actors: [
      actor('feature', { view: runningOn('tickets'), paths: ['tickets'] }),
      actor('ticket-02', { view: failedOn('review'), paths: ['review.failed'] }),
    ],
  })
  const [summary, ...others] = featureSummaries([second, first])

  it('is one summary that opens its newest run', () => {
    expect(others).toEqual([])
    expect(summary).toMatchObject({ feature: 'invoices', slug: 'send-invoices', latest: { id: 'run-2' }, runs: 2 })
  })

  it('keeps each step as the newest run that ran it left it, the feature’s step now highlighted', () => {
    expect(summary?.steps).toEqual([
      { step: 'plan', status: 'passed', current: false },
      { step: 'tickets', status: 'passed', current: true },
    ])
  })

  it('keeps each ticket as the newest run that knows it left it', () => {
    expect(summary?.tickets).toEqual([
      { id: '01', title: 'The invoice', state: 'done' },
      { id: '02', state: 'failed', step: 'review' },
      { id: '03', state: 'idle' },
    ])
  })
})

it('keeps a feature’s newest run alone when it resumed none of its earlier runs', () => {
  const newer = run('run-2', {
    status: 'running',
    slug: 'command-step',
    steps: [
      {
        step: tickets,
        status: 'passed',
        lastAttempt: { run: 'run-2', id: AttemptId.parse('invoices/02-tickets-1') },
      },
    ],
    tickets: [{ id: TicketId.parse('01') }],
    actors: [actor('ticket-01', { view: runningOn('implement'), paths: ['implement'] })],
  })
  const older = run('run-1', {
    status: 'stalled',
    slug: 'command-steps',
    steps: [
      {
        step: tickets,
        status: 'failed',
        lastAttempt: { run: 'run-1', id: AttemptId.parse('invoices/02-tickets-3') },
      },
    ],
    tickets: [{ id: TicketId.parse('01') }, { id: TicketId.parse('02') }],
    actors: [
      actor('ticket-01', { view: done, paths: ['DONE'] }),
      actor('ticket-02', { view: failedOn('review'), paths: ['review.failed'] }),
    ],
  })
  expect(featureSummaries([newer, older])).toEqual([
    {
      feature: 'invoices',
      slug: 'command-step',
      latest: newer,
      runs: 1,
      steps: [
        {
          step: 'tickets',
          status: 'passed',
          current: false,
          lastAttempt: { run: 'run-2', id: 'invoices/02-tickets-1' },
        },
      ],
      tickets: [{ id: '01', state: 'running', step: 'implement' }],
      startedBy: [],
    },
  ])
})

describe('a ticket queued for a workspace slot', () => {
  const queuedOn = (step: string, place: number): ActorView => ({
    state: 'queued',
    step: StepId.parse(step),
    attempt: 1,
    crashes: 0,
    place,
  })
  const ticketsOf = (status: RunSummary['status']) =>
    featureSummaries([
      run('run-1', {
        status,
        tickets: [{ id: TicketId.parse('01') }, { id: TicketId.parse('02') }],
        actors: [
          actor('ticket-01', { view: queuedOn('implement', 2), paths: ['implement'] }),
          actor('ticket-02', { view: runningOn('implement'), paths: ['implement'] }),
        ],
      }),
    ])[0]?.tickets

  it('is queued with its place while its run is live, apart from a running ticket', () => {
    expect(ticketsOf('running')).toEqual([
      { id: '01', state: 'queued', step: 'implement', place: 2 },
      { id: '02', state: 'running', step: 'implement' },
    ])
  })

  it('is left, with no place, once its run stopped', () => {
    expect(ticketsOf('stalled')).toEqual([
      { id: '01', state: 'left', step: 'implement' },
      { id: '02', state: 'left', step: 'implement' },
    ])
  })
})

it('counts the steps a run replayed before its tickets as passed', () => {
  const [summary] = featureSummaries([
    run('run-1', { steps: [{ step: plan }, { step: tickets }], tickets: [{ id: TicketId.parse('01') }] }),
  ])
  expect(summary?.steps.map((step) => step.status)).toEqual(['passed', 'passed'])
})

describe('the detours of a feature’s upstream', () => {
  const adr = StepId.parse('adr')
  const waitingOn = (step: string): ActorView => ({
    state: 'waiting',
    step: StepId.parse(step),
    on: 'human',
    accepts: ['gate.approved'],
  })

  it('keeps one an earlier run took in its place, though the resume did not take it again', () => {
    const [summary] = featureSummaries([
      run('run-2', { resumes: 'run-1', steps: [{ step: plan }, { step: tickets, status: 'passed' }] }),
      run('run-1', { resumedBy: 'run-2', steps: [{ step: plan }, { step: adr, status: 'passed' }, { step: tickets }] }),
    ])
    expect(summary?.steps.map(({ step }) => step)).toEqual(['plan', 'adr', 'tickets'])
  })

  it('shows a segment call waiting on a human while the feature stands at its gate', () => {
    const [summary] = featureSummaries([
      run('run-1', {
        steps: [{ step: plan, status: 'passed' }, { step: adr }, { step: tickets }],
        actors: [actor('feature', { view: waitingOn('adr--review'), paths: ['adr--review'] })],
      }),
    ])
    expect(summary?.steps).toEqual([
      { step: 'plan', status: 'passed', current: false },
      { step: 'adr', status: 'waiting', current: true },
      { step: 'tickets', current: false },
    ])
  })

  it('makes a segment call current while one of its steps runs', () => {
    const [summary] = featureSummaries([
      run('run-1', {
        status: 'running',
        steps: [
          { step: plan, status: 'passed' },
          { step: adr, status: 'running' },
        ],
        actors: [actor('feature', { view: runningOn('adr--pull'), paths: ['adr--pull.running'] })],
      }),
    ])
    expect(summary?.steps.map(({ current }) => current)).toEqual([false, true])
  })
})

it('tells a ticket left in a step by a run that stopped from one that runs it now', () => {
  const ticket = { id: TicketId.parse('01') }
  const [stopped] = featureSummaries([
    run('run-1', {
      tickets: [ticket],
      actors: [actor('ticket-01', { view: runningOn('implement'), paths: ['implement'] })],
    }),
  ])
  const [running] = featureSummaries([
    run('run-1', {
      status: 'running',
      tickets: [ticket],
      actors: [actor('ticket-01', { view: runningOn('implement'), paths: ['implement'] })],
    }),
  ])
  expect(stopped?.tickets).toEqual([{ id: '01', state: 'left', step: 'implement' }])
  expect(running?.tickets).toEqual([{ id: '01', state: 'running', step: 'implement' }])
})

it('leaves a ticket no actor shows idle, though its run stopped', () => {
  const [summary] = featureSummaries([run('run-1', { tickets: [{ id: TicketId.parse('01') }] })])
  expect(summary?.tickets).toEqual([{ id: '01', state: 'idle' }])
})

it('shows a ticket known only by its open attempt as running in a live run, and left in a stopped one', () => {
  const started = actor('ticket-01', { view: runningOn('implement') })
  const tickets = [{ id: TicketId.parse('01') }]
  const [live] = featureSummaries([run('run-1', { status: 'running', tickets, actors: [started] })])
  const [stopped] = featureSummaries([run('run-1', { status: 'stalled', tickets, actors: [started] })])
  expect(live?.tickets).toEqual([{ id: '01', state: 'running', step: 'implement' }])
  expect(stopped?.tickets).toEqual([{ id: '01', state: 'left', step: 'implement' }])
})

it('leaves a ticket whose actor has no step idle, and takes its step from its open attempt', () => {
  const ticket = { id: TicketId.parse('01') }
  const tracking: ActorView = { state: 'not started', after: [TicketId.parse('02')] }
  const attempt = {
    step: StepId.parse('implement'),
    attempt: 1,
    id: AttemptId.parse('invoices/03-implement-1'),
    startedAt: at,
  }
  const [bare] = featureSummaries([
    run('run-1', { tickets: [ticket], actors: [actor('ticket-01', { view: tracking })] }),
  ])
  const [started] = featureSummaries([
    run('run-1', { tickets: [ticket], actors: [{ ...actor('ticket-01', { view: tracking }), attempt }] }),
  ])
  expect(bare?.tickets).toEqual([{ id: '01', state: 'idle' }])
  expect(started?.tickets).toEqual([{ id: '01', state: 'idle', step: 'implement' }])
})

it('opens each step and ticket on its last attempt, in whichever run made it', () => {
  const attemptRef = (run: string, name: string) => ({ run, id: AttemptId.parse(`invoices/${name}`) })
  const ticket = TicketId.parse('01')
  const [summary] = featureSummaries([
    run('run-2', {
      resumes: 'run-1',
      steps: [{ step: plan }, { step: tickets }],
      tickets: [{ id: ticket, lastAttempt: attemptRef('run-2', '03-implement-2') }],
      actors: [actor('ticket-01', { view: failedOn('implement'), paths: ['implement.failed'] })],
    }),
    run('run-1', {
      resumedBy: 'run-2',
      steps: [
        { step: plan, status: 'passed', lastAttempt: attemptRef('run-1', '01-plan-1') },
        { step: tickets, status: 'passed', lastAttempt: attemptRef('run-1', '02-tickets-1') },
      ],
      tickets: [{ id: ticket, lastAttempt: attemptRef('run-1', '03-implement-1') }],
    }),
  ])
  expect(summary?.steps.map((step) => step.lastAttempt)).toEqual([
    attemptRef('run-1', '01-plan-1'),
    attemptRef('run-1', '02-tickets-1'),
  ])
  expect(summary?.tickets.map((t) => t.lastAttempt)).toEqual([attemptRef('run-2', '03-implement-2')])
})

describe('a feature whose run was followed by a block run', () => {
  it('is summarized by its run, not by the block run', () => {
    const real = run('run-1', {})
    const block = run('run-2', { command: 'block', startedAt: '2026-01-01T01:00:00.000Z' })

    expect(featureSummaries([block, real])).toMatchObject([{ feature: 'invoices', latest: { id: 'run-1' }, runs: 1 }])
  })
})

describe('a feature whose latest run was refused before it traced its pipeline', () => {
  it('is summarized by the run that traced it', () => {
    const stalled = run('run-1', { status: 'interrupted', steps: [{ step: plan, status: 'passed' }] })
    const refused = run('run-2', { pipelineName: undefined, status: 'interrupted' })

    const [summary, ...others] = featureSummaries([refused, stalled])

    expect(others).toEqual([])
    expect(summary?.latest.id).toBe('run-1')
    expect(summary?.steps).toMatchObject([{ step: plan, status: 'passed' }])
  })
})

describe('a run that prepares its environment', () => {
  it('is its feature’s summary though it traced no pipeline, and a run refused before its pipeline is not', () => {
    const preparing = run('run-2', { status: 'preparing', pipelineName: undefined })
    const refused = run('run-3', {
      status: 'interrupted',
      pipelineName: undefined,
      feature: FeatureName.parse('payroll'),
    })

    const summaries = featureSummaries([preparing, refused])

    expect(summaries.map(({ feature, latest }) => [feature, latest.id])).toEqual([['invoices', 'run-2']])
  })
})

describe('a resume that prepares its environment', () => {
  it('keeps the steps and tickets of the runs it resumes', () => {
    const first = run('run-1', {
      resumedBy: 'run-2',
      steps: [{ step: plan, status: 'passed' }],
      tickets: [{ id: TicketId.parse('01') }],
      actors: [actor('ticket-01', { view: done, paths: ['DONE'] })],
    })
    const resume = run('run-2', {
      command: 'resume',
      resumes: 'run-1',
      status: 'preparing',
      pipelineName: undefined,
      startedAt: '2026-01-01T01:00:00.000Z',
    })

    expect(featureSummaries([resume, first])).toMatchObject([
      {
        latest: { id: 'run-2' },
        runs: 2,
        steps: [{ step: 'plan', status: 'passed' }],
        tickets: [{ id: '01', state: 'done' }],
      },
    ])
  })
})

describe('the runs of a feature', () => {
  const first = run('run-1', { startedAt: day(1), resumedBy: 'run-2' })
  const second = run('run-2', { startedAt: day(2), resumes: 'run-1', command: 'resume' })
  const otherChain = run('run-3', { startedAt: day(3), resumedBy: 'run-4' })
  const otherChainResume = run('run-4', { startedAt: day(4), resumes: 'run-3', command: 'resume' })
  const block = run('run-5', { startedAt: day(5), command: 'block' })
  const untraced = run('run-6', { startedAt: day(6), pipelineName: undefined })
  const preparing = run('run-7', { startedAt: day(7), status: 'preparing', pipelineName: undefined })
  const elsewhere = run('run-8', { startedAt: day(8), feature: FeatureName.parse('payroll') })
  const all = [first, otherChainResume, elsewhere, second, block, untraced, otherChain]

  it('lists every chain of the feature, newest first, and nothing else', () => {
    expect(runsOfFeature(all, 'invoices').map(({ id }) => id)).toEqual(['run-4', 'run-3', 'run-2', 'run-1'])
  })

  it('counts a run that prepares its environment, though it traced no pipeline', () => {
    expect(runsOfFeature([...all, preparing], 'invoices')[0]?.id).toBe('run-7')
  })

  it('opens the newest run no other run resumed', () => {
    expect(latestRun(all, 'invoices')?.id).toBe('run-4')
    expect(latestRun([first, second], 'invoices')?.id).toBe('run-2')
    const sameTime = { ...second, startedAt: first.startedAt }
    expect(latestRun([first, sameTime], 'invoices')?.id).toBe('run-2')
  })

  it('has no latest run for a feature with none', () => {
    expect(latestRun(all, 'unknown')).toBeUndefined()
    expect(latestRun([block, untraced], 'invoices')).toBeUndefined()
  })
})

describe('who started the runs of a feature', () => {
  const startersOf = (runs: RunSummary[]) => featureSummaries(runs).map(({ startedBy }) => startedBy)

  it('names each one who ran it, the first to run it first', () => {
    const first = run('run-1', { startedAt: day(1), startedBy: 'A', resumedBy: 'run-2' })
    const second = run('run-2', { startedAt: day(2), startedBy: 'B', resumes: 'run-1', command: 'resume' })

    expect(startersOf([second, first])).toEqual([['A', 'B']])
  })

  it('names one who ran it only in an older chain', () => {
    const older = run('run-1', { startedAt: day(1), startedBy: 'A' })
    const newer = run('run-2', { startedAt: day(2), startedBy: 'B' })

    expect(startersOf([newer, older])).toEqual([['A', 'B']])
  })

  it('names one who ran it again once, where they first ran it', () => {
    const runs = [
      run('run-3', { startedAt: day(3), startedBy: 'A' }),
      run('run-2', { startedAt: day(2), startedBy: 'B' }),
      run('run-1', { startedAt: day(1), startedBy: 'A' }),
    ]

    expect(startersOf(runs)).toEqual([['A', 'B']])
  })

  it('names no one for a run that kept no name of who started it', () => {
    const past = run('run-1', { startedAt: day(1) })
    const named = run('run-2', { startedAt: day(2), startedBy: 'B' })

    expect(startersOf([named, past])).toEqual([['B']])
    expect(startersOf([past])).toEqual([[]])
  })

  it('names no one who ran only another feature, or only blocked it', () => {
    const own = run('run-1', { startedAt: day(1), startedBy: 'A' })
    const block = run('run-2', { startedAt: day(2), startedBy: 'C', command: 'block' })
    const elsewhere = run('run-3', { startedAt: day(3), startedBy: 'D', feature: FeatureName.parse('payroll') })

    expect(featureSummaries([elsewhere, block, own]).map(({ feature, startedBy }) => ({ feature, startedBy }))).toEqual(
      [
        { feature: 'payroll', startedBy: ['D'] },
        { feature: 'invoices', startedBy: ['A'] },
      ],
    )
  })
})
