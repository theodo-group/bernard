import { tmpdir } from 'node:os'
import { AttemptId, BranchName, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { describe, expect, it } from 'vitest'
import { jsonlTelemetry } from '#telemetry/jsonl.ts'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import { actorsOf, withLastActivity } from './actors.ts'
import type { ActorSummary } from './summary.ts'

const id = AttemptId.parse('invoices-01/01-implement-1')

const actor: ActorSummary = {
  actor: 'ticket-01',
  paths: [],
  view: { state: 'running', step: StepId.parse('implement'), attempt: 1, crashes: 0 },
  since: '2026-11-27T09:00:00.000Z',
  attempt: { step: StepId.parse('implement'), attempt: 1, id, startedAt: '2026-11-27T09:00:00.000Z' },
}

const at = (minute: number) => `2026-11-27T10:0${minute}:00.000Z`

async function activityOf(lines: string[]) {
  const telemetry = { ...jsonlTelemetry(tmpdir()), read: async () => lines }
  const [read] = await withLastActivity(telemetry, { run: 'run', actors: [actor] })
  return read?.attempt
}

describe('what a live session did last', () => {
  it('reads the time of the last stamped line', async () => {
    const attempt = await activityOf([`${at(1)} ▶ session`, `${at(2)} Done.`])

    expect(attempt).toMatchObject({ lastActivityAt: at(2), waitingOn: undefined })
  })

  it('waits on a Bash call that nothing closed, since the call', async () => {
    const attempt = await activityOf([`${at(1)} ▶ session`, `${at(2)} → Bash#aa pnpm test`])

    expect(attempt).toMatchObject({ lastActivityAt: at(2), waitingOn: { tool: 'Bash', at: at(2) } })
  })

  it('waits on a pending subagent call', async () => {
    const attempt = await activityOf([`${at(1)} → Agent#aa review`, `${at(2)} │ → Grep#bb TODO`])

    expect(attempt?.waitingOn).toEqual({ tool: 'Grep', at: at(2) })
  })

  it('waits on nothing once a result closes the call', async () => {
    const attempt = await activityOf([`${at(1)} → Bash#aa ls`, `${at(2)} ←#aa ok`])

    expect(attempt).toMatchObject({ lastActivityAt: at(2), waitingOn: undefined })
  })

  it('waits on nothing when the last line is text', async () => {
    const attempt = await activityOf([`${at(1)} → Bash#aa ls`, `${at(2)} ←#aa ok`, `${at(3)} Tests pass.`])

    expect(attempt?.waitingOn).toBeUndefined()
  })

  it('waits on nothing, and says no time, for an unstamped log', async () => {
    const attempt = await activityOf(['→ Bash#aa ls'])

    expect(attempt?.lastActivityAt).toBeUndefined()
    expect(attempt?.waitingOn).toBeUndefined()
  })

  it('skips a trailing meta line to find the call it waits on', async () => {
    const attempt = await activityOf([`${at(1)} → Bash#aa pnpm test`, `${at(2)} ■ success in 3s`])

    expect(attempt?.waitingOn).toEqual({ tool: 'Bash', at: at(1) })
  })

  it('reads the time of the last stamped line when the tail is unstamped', async () => {
    const attempt = await activityOf([`${at(1)} Reading`, 'unstamped tail'])

    expect(attempt?.lastActivityAt).toBe(at(1))
  })

  it('reads an empty log as none', async () => {
    expect(await activityOf([])).toMatchObject({ lastActivityAt: undefined, waitingOn: undefined })
  })
})

describe('the view an actor summary carries', () => {
  const ticket = TicketId.parse('01')
  const running = (attempt: number, crashes: number): ActorView => ({
    state: 'running',
    step: StepId.parse('implement'),
    attempt,
    crashes,
  })
  const state = (at: string, view: ActorView): PastTraceEvent => ({
    at,
    type: 'state',
    actor: 'ticket-01',
    paths: 'implement',
    view,
  })
  const start: PastTraceEvent = {
    at: '2026-11-27T09:00:30.000Z',
    type: 'step.start',
    where: 'invoices-01',
    attemptId: id,
    supervisor: 'none',
    step: StepId.parse('implement'),
    ticket,
    attempt: 2,
    request: {
      feature: FeatureName.parse('invoices'),
      ticket,
      step: StepId.parse('implement'),
      prompt: { params: {} },
      subagents: [],
      handoff: HandoffName.parse('implement'),
      attempt: 2,
      branch: BranchName.parse('feat/invoices'),
      baseBranch: BranchName.parse('main'),
    },
  }
  const ticketOf = (events: PastTraceEvent[]) => actorsOf(events).find((a) => a.actor === 'ticket-01')

  it('is the view of the last state event', () => {
    const events = [state('2026-11-27T09:00:00.000Z', running(1, 0)), state('2026-11-27T09:01:00.000Z', running(2, 1))]

    expect(ticketOf(events)?.view).toEqual(running(2, 1))
  })

  it('is a running view of its open attempt for an actor only a step start shows', () => {
    expect(ticketOf([start])?.view).toEqual(running(2, 0))
  })
})
