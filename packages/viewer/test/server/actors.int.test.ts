import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AttemptId } from '@bernard/contracts/ids'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  dir,
  IDENTITY,
  replaceTelemetry,
  setUpViewer,
  telemetry,
  trace,
  writtenRun,
} from '#viewer/test/helpers.ts'

setUpViewer()

afterEach(() => {
  vi.useRealTimers()
})

describe('the viewer API', () => {
  it('lists each actor of a run with its last state paths and open attempt, the feature first', async () => {
    const run = telemetry.start(IDENTITY)
    const step = (
      at: string,
      {
        type,
        ticket,
        attempt,
        name,
      }: { type: 'step.start' | 'step.end'; ticket: string; attempt: number; name: string },
    ) => ({
      at,
      type,
      where: `invoices-${ticket}`,
      attemptId: AttemptId.parse(`invoices-${ticket}/01-${name}-${attempt}`),
      supervisor: 'none',
      step: name,
      ticket,
      attempt,
      request: {
        feature: 'invoices',
        ticket,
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
      type: 'state',
      actor: 'feature',
      paths: 'tickets',
      view: { state: 'tracking' },
    })
    trace(run, {
      at: '2026-10-28T09:02:00.000Z',
      type: 'state',
      actor: 'ticket-02',
      paths: 'implement',
      view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
    })
    trace(run, step('2026-10-28T09:03:00.000Z', { type: 'step.start', ticket: '01', attempt: 1, name: 'implement' }))
    trace(run, step('2026-10-28T09:04:00.000Z', { type: 'step.end', ticket: '01', attempt: 1, name: 'implement' }))
    trace(run, {
      at: '2026-10-28T09:05:00.000Z',
      type: 'state',
      actor: 'ticket-01',
      paths: 'validate, review',
      view: { state: 'running', step: 'validate', attempt: 1, crashes: 0 },
    })
    trace(run, {
      at: '2026-10-28T09:06:00.000Z',
      type: 'state',
      actor: 'ticket-02',
      paths: 'validate',
      view: { state: 'running', step: 'validate', attempt: 1, crashes: 0 },
    })
    trace(run, step('2026-10-28T09:06:30.000Z', { type: 'step.start', ticket: '02', attempt: 1, name: 'validate' }))
    trace(run, step('2026-10-28T09:07:00.000Z', { type: 'step.start', ticket: '03', attempt: 1, name: 'implement' }))

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toMatchObject([
      {
        actors: [
          { actor: 'feature', paths: ['tickets'], since: '2026-10-28T09:01:00.000Z' },
          {
            actor: 'ticket-02',
            paths: ['validate'],
            since: '2026-10-28T09:06:00.000Z',
            attempt: {
              step: 'validate',
              attempt: 1,
              id: AttemptId.parse('invoices-02/01-validate-1'),
              startedAt: '2026-10-28T09:06:30.000Z',
            },
          },
          { actor: 'ticket-01', paths: ['validate', 'review'], since: '2026-10-28T09:05:00.000Z' },
          {
            actor: 'ticket-03',
            paths: [],
            since: '2026-10-28T09:07:00.000Z',
            attempt: {
              step: 'implement',
              attempt: 1,
              id: AttemptId.parse('invoices-03/01-implement-1'),
              startedAt: '2026-10-28T09:07:00.000Z',
            },
          },
        ],
      },
    ])
  })

  it('gives a running session the time of its last line, and the tool it waits on, a subagent’s included', async () => {
    const run = telemetry.start(IDENTITY)
    const attemptId = AttemptId.parse('invoices-01/01-implement-2')
    trace(run, {
      at: '2026-10-28T09:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
    })
    trace(run, {
      at: '2026-10-28T09:01:00.000Z',
      type: 'step.start',
      where: 'invoices-01',
      attemptId,
      supervisor: 'none',
      step: 'implement',
      ticket: '01',
      attempt: 2,
      request: {
        feature: 'invoices',
        ticket: '01',
        step: 'implement',
        skill: 'implement',
        handoff: 'implement',
        attempt: 2,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
    })
    vi.useFakeTimers({ now: new Date('2026-10-28T09:02:00.000Z'), toFake: ['Date'] })
    const log = (line: string) => run.append({ kind: 'attempt-log', attempt: attemptId }, line)
    const attemptOf = async () => {
      const runs = await (await fetch(`${await api()}/api/runs`)).json()
      return runs[0].actors[0].attempt
    }
    log('▶ session 1234 (claude-sonnet-5-5)')
    log('→ Read#olu_01 src/invoice.ts')
    log('←#olu_01 export const invoice = 1')
    log('Tests pass.')
    const idle = await attemptOf()

    expect(idle).toMatchObject({ id: attemptId, lastActivityAt: '2026-10-28T09:02:00.000Z' })
    expect(idle).not.toHaveProperty('waitingOn')
    expect(idle).not.toHaveProperty('lastCall')

    vi.setSystemTime(new Date('2026-10-28T09:03:00.000Z'))
    log('│ → Bash#olu_02 pnpm test')
    const waiting = await attemptOf()

    expect(waiting).toMatchObject({ waitingOn: { tool: 'Bash', at: '2026-10-28T09:03:00.000Z' } })

    log('│ ←#olu_02 ok')
    expect(await attemptOf()).not.toHaveProperty('waitingOn')
  })

  it('shows no activity for a session whose log carries no stamp', async () => {
    const run = telemetry.start(IDENTITY)
    const attemptId = AttemptId.parse('invoices-01/01-implement-1')
    trace(run, { at: '2026-10-28T09:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} })
    trace(run, {
      at: '2026-10-28T09:01:00.000Z',
      type: 'step.start',
      where: 'invoices-01',
      attemptId,
      supervisor: 'none',
      step: 'implement',
      ticket: '01',
      attempt: 1,
      request: {
        feature: 'invoices',
        ticket: '01',
        step: 'implement',
        skill: 'implement',
        handoff: 'implement',
        attempt: 1,
        branch: 'feat/invoices',
        baseBranch: 'main',
      },
    })
    mkdirSync(join(dir, 'runs', run.run, 'attempts', 'invoices-01'), { recursive: true })
    writeFileSync(join(dir, 'runs', run.run, 'attempts', 'invoices-01', '01-implement-1.log'), '→ Bash#aa ls\n')

    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs[0].actors[0].attempt).not.toHaveProperty('lastActivityAt')
    expect(runs[0].actors[0].attempt).not.toHaveProperty('waitingOn')
  })

  it('reads no session’s log for a run that ended or went silent', async () => {
    const jsonl = telemetry
    const reads: string[] = []
    replaceTelemetry({
      ...jsonl,
      read: (run, stream) => {
        reads.push(stream.kind)
        return jsonl.read(run, stream)
      },
    })
    const attemptId = AttemptId.parse('invoices-01/01-implement-1')
    const opened = (at: string) => [
      { at, type: 'run.pipeline', pipelineName: 'default', pipeline: {} },
      {
        at,
        type: 'step.start',
        where: 'invoices-01',
        attemptId,
        supervisor: 'none',
        step: 'implement',
        ticket: '01',
        attempt: 1,
        request: {
          feature: 'invoices',
          ticket: '01',
          step: 'implement',
          skill: 'implement',
          handoff: 'implement',
          attempt: 1,
          branch: 'feat/invoices',
          baseBranch: 'main',
        },
      },
    ]
    const passed = (n: number) => {
      const past = AttemptId.parse(`invoices-02/01-implement-${n}`)
      return {
        at: '2026-10-28T08:00:00.000Z',
        type: 'step.end',
        where: 'invoices-02',
        attemptId: past,
        supervisor: 'none',
        step: 'implement',
        ticket: '02',
        attempt: n,
        request: {
          feature: 'invoices',
          ticket: '02',
          step: 'implement',
          skill: 'implement',
          handoff: 'implement',
          attempt: n,
          branch: 'feat/invoices',
          baseBranch: 'main',
        },
        outcome: { result: 'passed', openQuestions: [] },
        handoff: { summary: 'done' },
        usage: { durationMs: 60_000 },
      }
    }
    const history = [2, 3, 4, 5, 6].map(passed)
    for (const run of ['ended', 'silent']) {
      mkdirSync(join(dir, 'runs', run, 'attempts', 'invoices-01'), { recursive: true })
      writeFileSync(join(dir, 'runs', run, 'attempts', 'invoices-01', '01-implement-1.log'), '→ Read#olu_01 a.ts\n')
    }

    writtenRun('ended', {
      events: [
        ...history,
        ...opened('2026-10-28T09:00:00.000Z'),
        { at: '2026-10-28T09:05:00.000Z', type: 'run.end', status: 'stalled', waiting: [], done: [] },
      ],
      updatedAt: new Date(),
    })
    writtenRun('silent', {
      events: [...history, ...opened('2026-10-28T08:00:00.000Z')],
      updatedAt: new Date(Date.now() - 60 * 60_000),
    })
    const runs = await (await fetch(`${await api()}/api/runs`)).json()

    expect(runs).toMatchObject([
      { id: 'silent', status: 'interrupted' },
      { id: 'ended', status: 'stalled' },
    ])
    expect(reads).toEqual(['trace', 'trace'])
    for (const { actors } of runs) {
      expect(actors[0].attempt).toMatchObject({ id: attemptId })
      expect(actors[0].attempt).not.toHaveProperty('lastActivityAt')
      expect(actors[0].attempt).not.toHaveProperty('waitingOn')
      expect(actors[0].attempt).not.toHaveProperty('baseline', expect.anything())
    }
  })
})
