import { describe, expect, it } from 'vitest'
import type { Launch } from '#viewer/shared/actions.ts'
import { markOf, ORDER } from './launch-steps.ts'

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
  return ORDER.map((step) => markOf(step, { launch, refused }))
}

describe('the steps a launch shows', () => {
  it('marks the checks failed on a launch refused while they run', () => {
    expect(marks({ refused: true })).toEqual(['failed', 'todo', 'todo', 'todo'])
  })

  it('keeps the checks done and marks the start of the process failed when its run session ends at once', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      spawning: '2026-11-17T10:00:10.000Z',
      failed: '2026-11-17T10:00:12.000Z',
    }
    expect(marks({ refused: true, state: 'failed', code: 2, at })).toEqual(['done', 'failed', 'todo', 'todo'])
  })

  it('marks the preparation of the run failed when its process ends before the run opens', () => {
    const at = {
      checking: '2026-11-17T10:00:00.000Z',
      spawning: '2026-11-17T10:00:10.000Z',
      booting: '2026-11-17T10:00:11.000Z',
      failed: '2026-11-17T10:00:30.000Z',
    }
    expect(marks({ refused: false, state: 'failed', code: 1, at })).toEqual(['done', 'done', 'failed', 'todo'])
  })
})
