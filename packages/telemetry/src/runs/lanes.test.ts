import { StepId } from '@bernard/contracts/ids'
import type { ActorView } from '@bernard/orchestrator/status/standing'
import { describe, expect, it } from 'vitest'
import { laneOf, ticketLane } from './lanes.ts'

const step = StepId.parse('implement')
const attempt = { step, attempt: 2, crashes: 0 }

describe('where a ticket stands, from its view', () => {
  it('is running in the accent tone for a running step', () => {
    expect(laneOf({ state: 'running', ...attempt })).toStrictEqual({ tone: 'running', step })
  })

  it('is queued, with its place, for a step queued for a workspace slot', () => {
    expect(laneOf({ state: 'queued', step, attempt: 1, crashes: 0, place: 2 })).toStrictEqual({
      tone: 'queued',
      step,
      place: 2,
    })
  })

  it('is queued while a process drives it', () => {
    const queued: ActorView = { state: 'queued', step, attempt: 1, crashes: 0, place: 1 }

    expect(ticketLane(queued, { driven: true })).toStrictEqual({ tone: 'queued', step, place: 1 })
  })

  it('is left by the stopped run for a queued step no process drives', () => {
    const queued: ActorView = { state: 'queued', step, attempt: 1, crashes: 0, place: 2 }

    expect(ticketLane(queued, { driven: false })).toStrictEqual({ tone: 'left', step })
  })

  it('is left by the stopped run, in its own tone', () => {
    expect(laneOf({ state: 'left', ...attempt })).toStrictEqual({ tone: 'left', step })
  })

  it('is failed for a retry with no reason', () => {
    expect(laneOf({ state: 'waiting', step, on: 'retry', error: 'tests red' })).toStrictEqual({ tone: 'failed', step })
  })

  it('is blocked for a retry a reason holds', () => {
    expect(laneOf({ state: 'waiting', step, on: 'retry', reason: 'wait for the key' })).toStrictEqual({
      tone: 'blocked',
      step,
    })
  })

  it('is waiting on answers for its decisions', () => {
    expect(laneOf({ state: 'waiting', step, on: 'answers', decisions: [] })).toStrictEqual({
      tone: 'waiting',
      step,
      waitingOn: 'answers',
    })
  })

  it('is waiting on a human at a gate', () => {
    expect(laneOf({ state: 'waiting', step, on: 'human', accepts: ['gate.approved'] })).toStrictEqual({
      tone: 'waiting',
      step,
      waitingOn: 'human',
    })
  })

  it.each<ActorView>([{ state: 'done' }, { state: 'not started', after: [] }, { state: 'tracking' }])(
    'is no lane for an actor with no step: $state',
    (view) => {
      expect(laneOf(view)).toBeUndefined()
    },
  )
})

describe('a ticket the trace has no state for', () => {
  it('is no lane', () => {
    expect(ticketLane(undefined, { driven: false })).toBeUndefined()
  })
})
