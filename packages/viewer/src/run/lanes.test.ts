import { StepId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { laneOf, ticketLane } from '@bernard/telemetry/runs/lanes'
import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { deriveRun } from './derive.ts'
import { laneChip, laneLabel } from './lanes.ts'

const step = StepId.parse('implement')
const attempt = { step, attempt: 2, crashes: 0 }

const labelOf = (view: ActorView, language: 'en' | 'fr' = 'en') => {
  const lane = laneOf(view)
  return lane && laneLabel(lane, i18n.getFixedT(language))
}

const RUNNING: ActorView = { state: 'running', ...attempt }
const QUEUED: ActorView = { state: 'queued', ...attempt, place: 2 }
const LEFT: ActorView = { state: 'left', ...attempt }
const FAILING: ActorView = { state: 'waiting', step, on: 'retry', error: 'tests red' }
const BLOCKED: ActorView = { state: 'waiting', step, on: 'retry', reason: 'wait for the key' }
const ANSWERS: ActorView = { state: 'waiting', step, on: 'answers', decisions: [] }
const GATE: ActorView = { state: 'waiting', step, on: 'human', accepts: ['gate.approved'] }

describe('the label of a ticket lane', () => {
  it.each([
    { lane: 'a running step', view: RUNNING, en: 'running', fr: 'en cours' },
    {
      lane: 'a ticket left by a stopped run',
      view: LEFT,
      en: 'left by the stopped run',
      fr: 'laissé par le run arrêté',
    },
    {
      lane: 'a retry with no reason',
      view: FAILING,
      en: 'failing, waits for a RETRY',
      fr: 'en échec, attend un RETRY',
    },
    { lane: 'a retry a reason holds', view: BLOCKED, en: 'blocked', fr: 'bloqué' },
    { lane: 'a queued step', view: QUEUED, en: 'waits for a slot, place 2', fr: 'attend un slot, place 2' },
    { lane: 'answers', view: ANSWERS, en: 'open question', fr: 'question ouverte' },
    { lane: 'a gate', view: GATE, en: 'waits for a human', fr: 'attend un humain' },
  ])('reads $en for $lane, $fr in French', ({ view, en, fr }) => {
    expect(labelOf(view)).toBe(en)
    expect(labelOf(view, 'fr')).toBe(fr)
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

  it('shows no live dot for a step queued for a workspace slot, in the default colour, unlike a waiting one', () => {
    const queued = laneOf({ state: 'queued', ...attempt, place: 1 })
    const waiting = laneOf({ state: 'waiting', step, on: 'human', accepts: ['gate.approved'] })
    expect(queued && laneChip(queued, { live: true })).toEqual({ color: 'default', liveDot: false })
    expect(waiting && laneChip(waiting, { live: true })).toEqual({ color: 'warning', liveDot: false })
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
    expect(lane && laneLabel(lane, i18n.getFixedT('en'))).toBe('left by the stopped run')
  })

  it('is running while a process drives the run', () => {
    const lane = ticketLane(run.views['ticket-01'], { driven: true })
    expect(lane).toEqual({ tone: 'running', step })
    expect(lane && laneLabel(lane, i18n.getFixedT('en'))).toBe('running')
  })
})
