import { AttemptId, BranchName, FeatureName, HandoffName, StepId, TicketId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { actorsOf } from '@bernard/telemetry/runs/actors'
import { featureSummaries } from '@bernard/telemetry/runs/features'
import type { RunSummary } from '@bernard/telemetry/runs/summary'
import type { PastTraceEvent } from '@bernard/telemetry/trace'
import { describe, expect, it } from 'vitest'
import { describeActor } from '#cli/answers/waits.ts'

const at = (minute: number) => `2026-11-03T14:0${minute}:00.000Z`
const implement = StepId.parse('implement')
const ticket = TicketId.parse('01')

describe('a ticket whose run stopped in its second attempt, after a crash in its first', () => {
  const view = (attempt: number, crashes: number): ActorView => ({
    state: 'running',
    step: implement,
    attempt,
    crashes,
  })
  const request = {
    feature: FeatureName.parse('invoices'),
    ticket,
    step: implement,
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    attempt: 2,
    branch: BranchName.parse('feat/invoices'),
    baseBranch: BranchName.parse('main'),
  }
  const events: PastTraceEvent[] = [
    { at: at(1), type: 'state', actor: 'ticket-01', paths: 'implement', view: view(1, 0) },
    { at: at(2), type: 'state', actor: 'ticket-01', paths: 'implement', view: view(2, 1) },
    {
      at: at(2),
      type: 'step.start',
      where: 'invoices-01',
      attemptId: AttemptId.parse('invoices-01/01-implement-2'),
      supervisor: 'none',
      step: implement,
      ticket,
      attempt: 2,
      request,
    },
    { at: at(3), type: 'run.end', status: 'stalled', waiting: [], done: [] },
  ]
  const run: RunSummary = {
    id: 'run-1',
    feature: FeatureName.parse('invoices'),
    command: 'run',
    pid: 1,
    pipelineName: 'default',
    status: 'stalled',
    startedAt: at(0),
    updatedAt: at(3),
    actors: actorsOf(events),
    steps: [],
    tickets: [{ id: ticket }],
  }

  it('is left in the feature summary the home page reads', () => {
    const [summary] = featureSummaries([run])

    expect(summary?.tickets).toEqual([{ id: '01', state: 'left', step: 'implement' }])
  })

  it('is left in the words of bernard status', () => {
    const actor = run.actors.find((a) => a.actor === 'ticket-01')?.view ?? { state: 'tracking' }

    expect(describeActor(actor)).toBe('implement #2 left by a stopped run, no result recorded (1 crash)')
  })
})
