import { StepId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { laneOf, ticketLane } from '@bernard/telemetry/runs/lanes'
import { describe, expect, it } from 'vitest'
import { deriveRun } from './derive.ts'
import { laneChip, laneLabel } from './lanes.ts'

const step = StepId.parse('implement')
const attempt = { step, attempt: 2, crashes: 0 }

const labelOf = (view: ActorView) => {
  const lane = laneOf(view)
  return lane && laneLabel(lane)
}

describe('the label of a ticket lane', () => {
  it('reads en cours for a running step', () => {
    expect(labelOf({ state: 'running', ...attempt })).toBe('en cours')
  })

  it('reads laissé par le run arrêté for a ticket left by a stopped run', () => {
    expect(labelOf({ state: 'left', ...attempt })).toBe('laissé par le run arrêté')
  })

  it('reads en échec for a retry with no reason', () => {
    expect(labelOf({ state: 'waiting', step, on: 'retry', error: 'tests red' })).toBe('en échec, attend un RETRY')
  })

  it('reads bloqué for a retry a reason holds', () => {
    expect(labelOf({ state: 'waiting', step, on: 'retry', reason: 'wait for the key' })).toBe('bloqué')
  })

  it('reads question ouverte for answers', () => {
    expect(labelOf({ state: 'waiting', step, on: 'answers', decisions: [] })).toBe('question ouverte')
  })

  it('reads attend un humain at a gate', () => {
    expect(labelOf({ state: 'waiting', step, on: 'human', accepts: ['gate.approved'] })).toBe('attend un humain')
  })
})

describe('the chip of a ticket lane', () => {
  it('shows no live dot for a ticket left by a stopped run, in the default colour', () => {
    const lane = laneOf({ state: 'left', ...attempt })
    expect(lane && laneChip(lane, { live: false })).toEqual({ color: 'default', liveDot: false })
    expect(lane && laneChip(lane, { live: true })).toEqual({ color: 'default', liveDot: false })
  })

  it('shows a live dot for a step a live run is running', () => {
    const lane = laneOf({ state: 'running', ...attempt })
    expect(lane && laneChip(lane, { live: true })).toEqual({ color: 'accent', liveDot: true })
  })

  it('shows no live dot for a running step once no process drives the run', () => {
    const lane = laneOf({ state: 'running', ...attempt })
    expect(lane && laneChip(lane, { live: false })).toEqual({ color: 'accent', liveDot: false })
  })
})

describe('a stalled run whose ticket was last running', () => {
  const at = '2026-01-01T00:00:00.000Z'
  const run = deriveRun([
    {
      run: 'run-1',
      events: [
        {
          type: 'state',
          at,
          actor: 'ticket-01',
          paths: 'implement.running',
          view: { state: 'running', ...attempt },
        },
        { type: 'run.end', at, status: 'stalled', waiting: [], done: [] },
      ],
    },
  ])

  it('is left, with no live dot', () => {
    const lane = ticketLane(run.views['ticket-01'], { driven: false })
    expect(lane).toEqual({ tone: 'left', step })
    expect(lane && laneLabel(lane)).toBe('laissé par le run arrêté')
  })

  it('is running while a process drives the run', () => {
    const lane = ticketLane(run.views['ticket-01'], { driven: true })
    expect(lane).toEqual({ tone: 'running', step })
    expect(lane && laneLabel(lane)).toBe('en cours')
  })
})
