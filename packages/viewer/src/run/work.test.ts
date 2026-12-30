import { AttemptId, BranchName, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import type { WorkKind } from '@bernard/contracts/record/trace'
import { aFinishedWork, aStartedWork } from '@bernard/testing/trace'
import { describe, expect, it } from 'vitest'
import { formatFor } from '#viewer/src/format-for.ts'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { deriveRun } from './derive.ts'
import type { TraceEvent } from './trace.ts'
import { inFlight, spentMs, workAround, workLabel, workResult, workTimes } from './work.ts'

const format = formatFor('en')
const en = { format, t: i18n.getFixedT('en') }
const fr = { format: formatFor('fr'), t: i18n.getFixedT('fr') }
const ticket = TicketId.parse('08')
const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()

const request = (step: StepId, attempt: number) => ({
  feature: FeatureName.parse('f'),
  step,
  skill: step,
  handoff: HandoffName.parse(step),
  attempt,
  branch: BranchName.parse('b'),
  baseBranch: BranchName.parse('main'),
  ticket,
})

function session(
  name: string,
  { attempt = 1, from, to }: { attempt?: number; from: number; to: number },
): TraceEvent[] {
  const step = StepId.parse(name)
  return [
    {
      type: 'step.start',
      at: at(from),
      where: '123-08',
      step,
      ticket,
      attempt,
      request: request(step, attempt),
      attemptId: AttemptId.parse(`123-08/${name}-${attempt}`),
      supervisor: 'tmux',
    },
    {
      type: 'step.end',
      at: at(to),
      where: '123-08',
      step,
      ticket,
      attempt,
      request: request(step, attempt),
      outcome: { result: 'passed', decisions: [] },
    },
  ]
}

const enter = (second: number, paths: string): TraceEvent => ({
  type: 'state',
  at: at(second),
  actor: 'ticket-08',
  paths,
  view: { state: 'running', step: StepId.parse('implement'), attempt: 1, crashes: 0 },
})

function piece(kind: WorkKind, { queued, ended = queued + 1 }: { queued: number; ended?: number }) {
  return aFinishedWork({
    workId: `123-08/${queued}-${kind}`,
    where: '123-08',
    ticket: '08',
    kind,
    queuedAt: at(queued),
    startedAt: at(queued),
    endedAt: at(ended),
  })
}

const byQueue = (events: TraceEvent[]) => [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))

const kinds = (events: TraceEvent[], attempt: number) => {
  const view = deriveRun([{ run: 'r', events: byQueue(events) }])
  const shown = view.attempts[attempt]
  const around = shown ? workAround(view, shown) : { before: [], after: [] }
  return { before: around.before.map((w) => w.kind), after: around.after.map((w) => w.kind) }
}

describe('the orchestrator’s work around a session', () => {
  it('counts the work queued before a session before it, and the work after it after it', () => {
    const events = [
      ...piece('prepare', { queued: 1 }),
      enter(2, 'implement.running'),
      ...piece('checkpoint', { queued: 3 }),
      ...session('implement', { from: 10, to: 20 }),
      ...piece('scope-check', { queued: 21 }),
      ...piece('record', { queued: 23 }),
      ...piece('push', { queued: 25 }),
      ...piece('prepare', { queued: 30 }),
      enter(31, 'validate.running'),
      ...session('validate', { from: 40, to: 50 }),
    ]
    expect(kinds(events, 0)).toEqual({ before: ['prepare', 'checkpoint'], after: ['scope-check', 'record', 'push'] })
    expect(kinds(events, 1)).toEqual({ before: ['prepare'], after: [] })
  })

  it('counts a push queued after the session after it, though it ends once the next step began', () => {
    const events = [
      ...piece('prepare', { queued: 1 }),
      ...session('implement', { from: 10, to: 20 }),
      ...piece('push', { queued: 21, ended: 45 }),
      ...piece('prepare', { queued: 30 }),
      enter(31, 'validate.running'),
      ...session('validate', { from: 40, to: 50 }),
    ]
    expect(kinds(events, 0).after).toEqual(['push'])
    expect(kinds(events, 1).before).toEqual(['prepare'])
  })

  it('starts the before of a rerun after a crash at its own prepare', () => {
    const crashed = session('implement', { from: 10, to: 20 }).map((event) =>
      event.type === 'step.end' ? { ...event, outcome: undefined, error: 'the session wrote nothing' } : event,
    )
    const events = [
      ...piece('prepare', { queued: 1 }),
      ...crashed,
      ...piece('restore', { queued: 21 }),
      ...piece('prepare', { queued: 25 }),
      ...piece('checkpoint', { queued: 27 }),
      ...session('implement', { attempt: 2, from: 30, to: 40 }),
    ]
    expect(kinds(events, 0)).toEqual({ before: ['prepare'], after: ['restore'] })
    expect(kinds(events, 1).before).toEqual(['prepare', 'checkpoint'])
  })

  it('stops counting the work after a session once its ticket entered another state', () => {
    const events = [
      ...session('implement', { from: 10, to: 20 }),
      ...piece('record', { queued: 21 }),
      enter(22, 'human-review.waiting'),
      ...piece('other', { queued: 23 }),
    ]
    expect(kinds(events, 0).after).toEqual(['record'])
  })

  it('counts the ticket’s record, made in the feature’s working copy, after the ticket’s session', () => {
    const events = [
      ...session('implement', { from: 10, to: 20 }),
      ...aFinishedWork({ workId: 'f/1-record', where: 'f', ticket: '08', kind: 'record', queuedAt: at(21) }),
    ]
    expect(kinds(events, 0).after).toEqual(['record'])
  })

  it('shows only the time running of work that never waited in the queue', () => {
    const [work] = deriveRun([
      { run: 'r', events: aFinishedWork({ queuedAt: at(0), startedAt: at(0), endedAt: at(2) }) },
    ]).work
    expect(work && workTimes(work, { now: 0, ...en })).toBe('2 s')
  })

  it.each([
    { result: 'in flight', events: aStartedWork(), label: '…', ko: false },
    { result: 'ok', events: aFinishedWork(), label: 'ok', ko: false },
    { result: 'failed', events: aFinishedWork({ error: 'git failed' }), label: 'ko', ko: true },
    {
      result: 'timed out',
      events: aFinishedWork({ error: 'git timed out', timedOut: true }),
      label: 'ko, timed out',
      ko: true,
    },
  ])('tells work that is $result apart', ({ events, label, ko }) => {
    const [work] = deriveRun([{ run: 'r', events }]).work
    expect(work && workResult(work, en.t)).toEqual({ label, ko })
  })

  it('words work that timed out in French', () => {
    const [work] = deriveRun([{ run: 'r', events: aFinishedWork({ error: 'git timed out', timedOut: true }) }]).work
    expect(work && workResult(work, fr.t)).toEqual({ label: 'ko, expiré', ko: true })
  })

  it('takes the time in the queue and the time running into the total', () => {
    const [work] = deriveRun([
      {
        run: 'r',
        events: aFinishedWork({ queuedAt: at(0), startedAt: at(230), endedAt: at(232) }),
      },
    ]).work
    expect(work && spentMs(work, 0)).toBe(232_000)
    expect(work && workTimes(work, { now: 0, ...en })).toBe('queued 3 min 50, 2 s')
    expect(work && workTimes(work, { now: 0, ...fr })).toBe('en file 3 min 50, 2 s')
  })
})

describe('the orchestrator’s work in flight', () => {
  it('names the work in flight with its time in the queue, then its time running', () => {
    const queued = deriveRun([{ run: 'r', events: aStartedWork({ where: '123-08', queuedAt: at(0) }).slice(0, 1) }])
    const running = deriveRun([
      { run: 'r', events: aStartedWork({ where: '123-08', queuedAt: at(0), startedAt: at(120) }) },
    ])
    const [waiting] = inFlight(queued, TicketId.parse('01'))
    const [pushing] = inFlight(running, TicketId.parse('01'))
    expect(waiting && workLabel(waiting, { now: Date.parse(at(120)), ...en })).toBe('push 123-08, queued 2 min 00')
    expect(pushing && workLabel(pushing, { now: Date.parse(at(124)), ...en })).toBe('push 123-08, queued 2 min 00, 4 s')
  })

  it('names the work in flight in French', () => {
    const queued = deriveRun([{ run: 'r', events: aStartedWork({ where: '123-08', queuedAt: at(0) }).slice(0, 1) }])
    const [waiting] = inFlight(queued, TicketId.parse('01'))
    expect(waiting && workLabel(waiting, { now: Date.parse(at(120)), ...fr })).toBe('push 123-08, en file 2 min 00')
  })

  it('shows a ticket’s landing and the feature’s push in the feature lane, not the ticket’s', () => {
    const view = deriveRun([
      {
        run: 'r',
        events: [
          ...aStartedWork({ workId: 'f/1-land', where: 'f', ticket: '08', kind: 'land' }),
          ...aStartedWork({ workId: 'f/2-push', where: 'f', ticket: undefined, kind: 'push' }),
        ],
      },
    ])
    expect(inFlight(view, ticket)).toEqual([])
    expect(inFlight(view).map((w) => w.kind)).toEqual(['land', 'push'])
  })

  it('ends ko the work of a run that another one resumed', () => {
    const view = deriveRun([
      { run: 'r1', events: aStartedWork() },
      { run: 'r2', events: [] },
    ])
    expect(view.work[0]).toMatchObject({ endedAt: '2026-11-01T10:00:03.000Z', abandoned: true })
    const [work] = view.work
    expect(work && workResult(work, en.t)).toEqual({ label: 'ko', ko: true })
  })
})
