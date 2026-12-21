import { StepId } from '@bernard/contracts/ids'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, replayKey, takeLine, waitsForEvent } from './lines.ts'

const outcome = { result: 'passed' as const, openQuestions: [] }
const result = (step: string, attempt: number): RecordLine => ({
  kind: 'result',
  step: StepId.parse(step),
  attempt,
  outcome,
})
const block: RecordLine = { kind: 'event', event: { type: 'block', reason: 'wait' } }

const fresh: RecordLine = { kind: 'event', event: { type: 'fresh' } }

const lane = aStepRequest({ step: StepId.parse('review'), laneOf: StepId.parse('checks') })
const plain = aStepRequest({ step: StepId.parse('review') })
const at = { step: StepId.parse('review'), attempt: 1 }

describe('the line a request meets in its record', () => {
  const queue = [result('validate', 1), result('review', 2), result('review', 1)]

  it('is the head of the queue for a plain step', () => {
    expect(lineFor(queue, { at, request: plain, kinds: ['result'] })).toBe(queue[0])
  })

  it('is the requested attempt of a lane, wherever it sits in the queue', () => {
    expect(lineFor(queue, { at, request: lane, kinds: ['result'] })).toBe(queue[2])
  })

  it('is a later attempt of a lane when the requested one is missing', () => {
    expect(lineFor(queue.slice(0, 2), { at, request: lane, kinds: ['result'] })).toBe(queue[1])
  })

  it('is no line for a lane whose step has none, whatever its siblings left', () => {
    expect(lineFor([result('validate', 1)], { at, request: lane, kinds: ['result'] })).toBeUndefined()
  })

  it('is the line of the requested kind of a lane attempt that left a result and a scope line', () => {
    const scope: RecordLine = { kind: 'scope', step: StepId.parse('review'), attempt: 1, outcome }
    const both = [result('review', 1), scope]
    expect(lineFor(both, { at, request: lane, kinds: ['scope'] })).toBe(scope)
    expect(lineFor(both, { at, request: lane, kinds: ['result', 'crash'] })).toBe(both[0])
  })

  it('is the first line of a lane whose only line is of an earlier attempt', () => {
    const earlier = result('review', 1)
    expect(lineFor([earlier], { at: { ...at, attempt: 2 }, request: lane, kinds: ['result'] })).toBe(earlier)
  })
})

describe('an event that comes before the next line of a step', () => {
  const retry: RecordLine = { kind: 'event', event: { type: 'retry' } }

  it('holds back a lane, whose line is taken after it', () => {
    const queue = [result('validate', 1), retry, result('review', 1)]
    expect(waitsForEvent(queue, { at, request: lane, kinds: ['result'] })).toBe(true)
  })

  it('leaves a lane whose line comes first', () => {
    const queue = [result('validate', 1), result('review', 1), retry]
    expect(waitsForEvent(queue, { at, request: lane, kinds: ['result'] })).toBe(false)
  })

  it('leaves a lane that has no line left, which runs live', () => {
    expect(waitsForEvent([retry], { at, request: lane, kinds: ['result'] })).toBe(false)
  })

  it('leaves a plain step, which meets the head of the queue', () => {
    expect(waitsForEvent([retry, result('review', 1)], { at, request: plain, kinds: ['result'] })).toBe(false)
  })
})

describe('the key a running session is known by while a record replays', () => {
  it('is the record for a plain step, and the record and the step for a lane', () => {
    expect(replayKey(plain, '01')).toBe('01')
    expect(replayKey(lane, '01')).toBe('01/review')
    expect(replayKey(lane, '02')).not.toBe(replayKey(lane, '01'))
  })
})

describe('a block or a fresh start that comes before the lines of a step', () => {
  it('interrupts a lane when only its siblings’ lines come before it', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), block], { at, request: lane })).toBe(true)
  })

  it('leaves a lane whose own line comes first', () => {
    expect(interruptedByBlockOrFresh([result('review', 1), block], { at, request: lane })).toBe(false)
  })

  it('interrupts a lane when a fresh start comes before its own line, as a block does', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), fresh], { at, request: lane })).toBe(true)
    expect(interruptedByBlockOrFresh([result('review', 1), fresh], { at, request: lane })).toBe(false)
  })

  it('interrupts a plain step only when a fresh start heads the queue', () => {
    expect(interruptedByBlockOrFresh([fresh, result('validate', 1)], { at, request: plain })).toBe(true)
    expect(interruptedByBlockOrFresh([result('validate', 1), fresh], { at, request: plain })).toBe(false)
  })

  it('interrupts a plain step only when the block heads the queue', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), block], { at, request: plain })).toBe(false)
    expect(interruptedByBlockOrFresh([block, result('validate', 1)], { at, request: plain })).toBe(true)
  })
})

it('takes a line out of the queue and leaves the others in their order', () => {
  const review = result('review', 1)
  const queue = [result('validate', 1), review, result('audit', 1)]
  takeLine(queue, review)
  expect(queue.map((line) => line.kind === 'result' && line.step)).toEqual(['validate', 'audit'])
})
