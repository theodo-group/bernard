import { describe, expect, it } from 'vitest'
import type { Launch } from '#viewer/shared/actions.ts'
import { isTimed, markOf, stepsOf } from './launch-steps.ts'

const marks = ({ refused, ...overrides }: Partial<Launch> & { refused: boolean }) => {
  const launch: Launch = {
    id: 'l1',
    command: 'resume',
    feature: 'invoices',
    state: 'checking',
    at: { checking: '2026-11-17T10:00:00.000Z' },
    log: [],
    ...overrides,
  }
  return stepsOf(launch).map((step) => [step, markOf(step, { launch, refused })])
}

describe('the steps a launch shows', () => {
  it('marks the checks failed on a launch refused while they run', () => {
    expect(marks({ refused: true })).toEqual([
      ['checking', 'failed'],
      ['spawning', 'todo'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })

  it('keeps the checks done and marks the start of the process failed when its run session ends at once', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      spawning: '2026-11-17T10:00:10.000Z',
      failed: '2026-11-17T10:00:12.000Z',
    }
    expect(marks({ refused: true, state: 'failed', code: 2, at })).toEqual([
      ['checking', 'done'],
      ['spawning', 'failed'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })

  it('marks the preparation of the run failed when its process ends before the run opens', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      spawning: '2026-11-17T10:00:10.000Z',
      booting: '2026-11-17T10:00:11.000Z',
      failed: '2026-11-17T10:00:30.000Z',
    }
    expect(marks({ refused: false, state: 'failed', code: 1, at })).toEqual([
      ['checking', 'done'],
      ['spawning', 'done'],
      ['booting', 'failed'],
      ['started', 'todo'],
    ])
  })

  it('marks the queue done and the preparation of the run host active on a launch that took its slot', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      queued: '2026-11-17T10:00:05.000Z',
      hosting: '2026-11-17T10:00:15.000Z',
    }
    expect(marks({ refused: false, state: 'hosting', at })).toEqual([
      ['checking', 'done'],
      ['queued', 'done'],
      ['hosting', 'active'],
      ['spawning', 'todo'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })

  it('shows the queue for a workspace slot after the checks, at work, while the launch waits in it', () => {
    const at = { checking: '2026-11-17T10:00:00.000Z', queued: '2026-11-17T10:00:05.000Z' }
    expect(marks({ refused: false, state: 'queued', place: { place: 2, of: 3 }, at })).toEqual([
      ['checking', 'done'],
      ['queued', 'active'],
      ['spawning', 'todo'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })

  it('keeps the queue done once a slot freed and the process starts', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      queued: '2026-11-17T10:00:05.000Z',
      spawning: '2026-11-17T10:20:00.000Z',
    }
    expect(marks({ refused: false, state: 'spawning', at })).toEqual([
      ['checking', 'done'],
      ['queued', 'done'],
      ['spawning', 'active'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })

  it('shows no queue for a launch that found a free slot', () => {
    const at = { checking: '2026-11-17T10:00:00.000Z', spawning: '2026-11-17T10:00:02.000Z' }
    expect(marks({ refused: false, state: 'spawning', at })).toEqual([
      ['checking', 'done'],
      ['spawning', 'active'],
      ['booting', 'todo'],
      ['started', 'todo'],
    ])
  })
})

describe('the steps of a launch that show a duration', () => {
  it('shows the duration of a step that is done or at work', () => {
    expect(isTimed('queued', 'done')).toBe(true)
    expect(isTimed('hosting', 'active')).toBe(true)
  })

  it('shows none for a step to come or for the last one', () => {
    expect(isTimed('booting', 'todo')).toBe(false)
    expect(isTimed('started', 'done')).toBe(false)
  })
})
