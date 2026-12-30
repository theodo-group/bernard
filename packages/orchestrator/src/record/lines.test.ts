import { StepId } from '@bernard/contracts/ids'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, waitsForEvent } from './lines.ts'

const outcome = { result: 'passed' as const, decisions: [] }
const result = (step: string, attempt: number): RecordLine => ({
  kind: 'result',
  step: StepId.parse(step),
  attempt,
  outcome,
})
const block: RecordLine = { kind: 'event', event: { type: 'block', reason: 'wait' } }

const fresh: RecordLine = { kind: 'event', event: { type: 'fresh' } }

const lane = aStepRequest({ ref: anAttemptRef({ step: StepId.parse('review') }), laneOf: StepId.parse('checks') })
const plain = aStepRequest({ ref: anAttemptRef({ step: StepId.parse('review') }) })

describe('the line a request meets in its record', () => {
  const queue = [result('validate', 1), result('review', 2), result('review', 1)]

  it('is the head of the queue for a plain step', () => {
    expect(lineFor(queue, { request: plain, kinds: ['result'] })).toBe(queue[0])
  })

  it('is the requested attempt of a lane, wherever it sits in the queue', () => {
    expect(lineFor(queue, { request: lane, kinds: ['result'] })).toBe(queue[2])
  })

  it('is a later attempt of a lane when the requested one is missing', () => {
    expect(lineFor(queue.slice(0, 2), { request: lane, kinds: ['result'] })).toBe(queue[1])
  })

  it('is no line for a lane whose step has none, whatever its siblings left', () => {
    expect(lineFor([result('validate', 1)], { request: lane, kinds: ['result'] })).toBeUndefined()
  })

  it('is the line of the requested kind of a lane attempt that left a result and a scope line', () => {
    const scope: RecordLine = { kind: 'scope', step: StepId.parse('review'), attempt: 1, outcome }
    const both = [result('review', 1), scope]
    expect(lineFor(both, { request: lane, kinds: ['scope'] })).toBe(scope)
    expect(lineFor(both, { request: lane, kinds: ['result', 'crash'] })).toBe(both[0])
  })

  it('is the first line of a lane whose only line is of an earlier attempt', () => {
    const earlier = result('review', 1)
    expect(
      lineFor([earlier], {
        request: { ...lane, ref: anAttemptRef({ step: StepId.parse('review'), attempt: 2 }) },
        kinds: ['result'],
      }),
    ).toBe(earlier)
  })
})

describe('an event that comes before the next line of a step', () => {
  const retry: RecordLine = { kind: 'event', event: { type: 'retry' } }

  it('holds back a lane, whose line is taken after it', () => {
    const queue = [result('validate', 1), retry, result('review', 1)]
    expect(waitsForEvent(queue, { request: lane, kinds: ['result'] })).toBe(true)
  })

  it('leaves a lane whose line comes first', () => {
    const queue = [result('validate', 1), result('review', 1), retry]
    expect(waitsForEvent(queue, { request: lane, kinds: ['result'] })).toBe(false)
  })

  it('leaves a lane that has no line left, which runs live', () => {
    expect(waitsForEvent([retry], { request: lane, kinds: ['result'] })).toBe(false)
  })

  it('leaves a plain step, which meets the head of the queue', () => {
    expect(waitsForEvent([retry, result('review', 1)], { request: plain, kinds: ['result'] })).toBe(false)
  })
})

describe('a block or a fresh start that comes before the lines of a step', () => {
  it('interrupts a lane when only its siblings’ lines come before it', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), block], lane)).toBe(true)
  })

  it('leaves a lane whose own line comes first', () => {
    expect(interruptedByBlockOrFresh([result('review', 1), block], lane)).toBe(false)
  })

  it('interrupts a lane when a fresh start comes before its own line, as a block does', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), fresh], lane)).toBe(true)
    expect(interruptedByBlockOrFresh([result('review', 1), fresh], lane)).toBe(false)
  })

  it('interrupts a plain step only when a fresh start heads the queue', () => {
    expect(interruptedByBlockOrFresh([fresh, result('validate', 1)], plain)).toBe(true)
    expect(interruptedByBlockOrFresh([result('validate', 1), fresh], plain)).toBe(false)
  })

  it('interrupts a plain step only when the block heads the queue', () => {
    expect(interruptedByBlockOrFresh([result('validate', 1), block], plain)).toBe(false)
    expect(interruptedByBlockOrFresh([block, result('validate', 1)], plain)).toBe(true)
  })
})
