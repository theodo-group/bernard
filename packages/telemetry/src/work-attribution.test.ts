import type { WorkKind } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import { type WorkAround, type WorkAttribution, workAttribution } from './work-attribution.ts'

type Line =
  | { queued: WorkKind; ticket?: string }
  | { start: string; ticket?: string }
  | { end: string; ticket?: string }
  | { moved: string | undefined }

const placeOf = (around: WorkAround<string> | 'waiting' | undefined) =>
  around === undefined ? 'run' : around === 'waiting' ? 'waiting' : `${around.side} ${around.attempt}`

function play(attribution: WorkAttribution<string>, { line, id }: { line: Line; id: string }): Record<string, string> {
  if ('queued' in line) {
    return { [id]: placeOf(attribution.queued({ workId: id, ticket: line.ticket, kind: line.queued })) }
  }
  if ('start' in line) {
    const before = attribution.attemptStarted({ ticket: line.ticket, attempt: line.start })
    return Object.fromEntries(before.map((waiting) => [waiting, `before ${line.start}`]))
  }
  if ('end' in line) {
    attribution.attemptEnded({ ticket: line.ticket, attempt: line.end })
  } else {
    attribution.moved(line.moved)
  }
  return {}
}

function attribute(lines: Line[]): Record<string, string> {
  const attribution = workAttribution<string>()
  const placed: Record<string, string> = {}
  for (const [index, line] of lines.entries()) {
    Object.assign(placed, play(attribution, { line, id: 'queued' in line ? `${index}-${line.queued}` : '' }))
  }
  return placed
}

describe('the attempt a piece of the orchestrator’s work belongs to', () => {
  it('gives every prepare and the checkpoint before a session to its attempt, in the runner’s order', () => {
    expect(
      attribute([
        { queued: 'prepare', ticket: '01' },
        { moved: '01' },
        { queued: 'checkpoint', ticket: '01' },
        { queued: 'prepare', ticket: '01' },
        { queued: 'prepare', ticket: '01' },
        { start: 'implement-1', ticket: '01' },
      ]),
    ).toEqual({
      '0-prepare': 'before implement-1',
      '2-checkpoint': 'before implement-1',
      '3-prepare': 'before implement-1',
      '4-prepare': 'before implement-1',
    })
  })

  it('gives the work during and after a session to its attempt, until the next prepare', () => {
    expect(
      attribute([
        { start: 'implement-1', ticket: '01' },
        { queued: 'record', ticket: '01' },
        { end: 'implement-1', ticket: '01' },
        { queued: 'scope-check', ticket: '01' },
        { queued: 'record', ticket: '01' },
        { queued: 'push', ticket: '01' },
        { queued: 'prepare', ticket: '01' },
        { moved: '01' },
        { start: 'validate-1', ticket: '01' },
      ]),
    ).toEqual({
      '1-record': 'after implement-1',
      '3-scope-check': 'after implement-1',
      '4-record': 'after implement-1',
      '5-push': 'after implement-1',
      '6-prepare': 'before validate-1',
    })
  })

  it('gives the run the work its actor queues once it entered another state', () => {
    expect(
      attribute([
        { start: 'tickets-1' },
        { end: 'tickets-1' },
        { queued: 'record' },
        { moved: undefined },
        { queued: 'other' },
      ]),
    ).toEqual({ '2-record': 'after tickets-1', '4-other': 'run' })
  })

  it('starts the before of a rerun after a crash at its prepare', () => {
    expect(
      attribute([
        { start: 'implement-1', ticket: '01' },
        { end: 'implement-1', ticket: '01' },
        { queued: 'record', ticket: '01' },
        { queued: 'prepare', ticket: '01' },
        { start: 'implement-2', ticket: '01' },
      ]),
    ).toEqual({ '2-record': 'after implement-1', '3-prepare': 'before implement-2' })
  })

  it('gives a ticket’s record, made in the feature’s working copy, to the ticket’s attempt', () => {
    expect(
      attribute([
        { start: 'tickets-1' },
        { end: 'tickets-1' },
        { start: 'implement-1', ticket: '01' },
        { end: 'implement-1', ticket: '01' },
        { queued: 'record', ticket: '01' },
        { queued: 'record' },
      ]),
    ).toEqual({ '4-record': 'after implement-1', '5-record': 'after tickets-1' })
  })

  it('gives the run a ticket’s landing and a release, even after a session', () => {
    expect(
      attribute([
        { start: 'implement-1', ticket: '01' },
        { end: 'implement-1', ticket: '01' },
        { queued: 'land', ticket: '01' },
        { queued: 'release', ticket: '01' },
      ]),
    ).toEqual({ '2-land': 'run', '3-release': 'run' })
  })
})
