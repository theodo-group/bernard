import { ActorId } from '@bernard/contracts/actor-id'
import { StepId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { idle } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import type { Decision } from '#orchestrator/status/answer.ts'
import { ActorRecord } from './actor-record.ts'
import type { RecordLine } from './layout.ts'

const FIRST = ActorId.forTicket(id.FEATURE, id.FIRST_TICKET)
const REVIEW = StepId.parse('review')

function result(step: string, attempt = 1): RecordLine {
  return {
    kind: 'result',
    step: StepId.parse(step),
    attempt,
    outcome: { result: 'passed', decisions: [] },
  }
}

function decision(detail: string): Decision {
  return { kind: 'auto-approval', step: REVIEW, detail }
}

function decided(detail: string): RecordLine {
  return { kind: 'decision', decision: decision(detail) }
}

const retry: RecordLine = { kind: 'event', event: { type: 'retry' } }
const landed: RecordLine = { kind: 'landed', ticket: id.FIRST_TICKET }
const tracked: RecordLine = { kind: 'tracked', ticket: id.FIRST_TICKET, trackerKey: 'ABC-1' }

function recordOf(...lines: RecordLine[]) {
  const written: RecordLine[] = []
  const record = new ActorRecord(FIRST, {
    lines,
    write: async (_actorId, line) => {
      written.push(line)
    },
  })
  return { record, written }
}

async function isSettled(promise: Promise<void>) {
  let settled = false
  void promise.then(() => {
    settled = true
  })
  await idle()
  return settled
}

describe('the lines a record has left to replay', () => {
  it('are all but the decisions, which the machine takes again itself', () => {
    const { record } = recordOf(decided('kept'), result('review'))
    expect(record.next).toEqual(result('review'))
    expect(recordOf(decided('kept')).record.replaying).toBe(false)
  })

  it('are taken from anywhere, the others kept in order, until none is left', () => {
    const [first, second, third] = [result('validate'), result('review'), result('audit')]
    const { record } = recordOf(first, second, third)

    record.take(second)
    expect(record.next).toBe(first)
    record.take(first)
    expect(record.next).toBe(third)
    record.take(third)
    expect(record.replaying).toBe(false)
  })

  it('refuse a line already taken, and keep the ones left', () => {
    const [first, second] = [result('validate'), result('review')]
    const { record } = recordOf(first, second)
    record.take(first)
    expect(() => record.take(first)).toThrow('no such line left to replay: the result of validate #1')
    expect(record.next).toBe(second)
  })

  it('tell whether a ticket lands later', () => {
    const { record } = recordOf(landed)
    expect(record.landsLater(id.FIRST_TICKET)).toBe(true)
    expect(record.landsLater(id.SECOND_TICKET)).toBe(false)
    record.take(landed)
    expect(record.landsLater(id.FIRST_TICKET)).toBe(false)
  })
})

describe('the lanes that wait for an event', () => {
  it.each([
    ['a human event', retry],
    ['a landing', landed],
  ])('all wake once %s is taken', async (_name, line) => {
    const { record } = recordOf(line)
    const lanes = [record.eventTaken(), record.eventTaken()]
    record.take(line)
    await expect(Promise.all(lanes)).resolves.toHaveLength(2)
  })

  it.each([
    ['a result', result('review')],
    ['a tracked ticket', tracked],
  ])('stay asleep when %s is taken', async (_name, line) => {
    const { record } = recordOf(line)
    const lane = record.eventTaken()
    record.take(line)
    expect(await isSettled(lane)).toBe(false)
  })
})

describe('a divergence of a record', () => {
  const ref = anAttemptRef({ step: StepId.parse('implement') })

  it('names the line by its number in the file, the decisions and the lines taken included', () => {
    const [first, second] = [result('validate'), result('review')]
    const { record } = recordOf(first, decided('kept'), second)
    record.take(first)
    expect(record.divergedFromStep(ref, second)).toMatchObject({
      message:
        'the record of 01 diverges from the pipeline: its line 3 holds the result of review #1 where the machine runs implement #1',
      record: '01',
      line: 3,
      remove: false,
    })
    expect(record.divergedFromScope(ref, second)).toMatchObject({
      message: expect.stringContaining('where the machine checks the write scope of implement #1'),
      line: 3,
      remove: false,
    })
  })

  it('points at the result already replayed for the same attempt, as the line to remove', () => {
    const [replayed, again] = [result('review'), result('review')]
    const { record } = recordOf(retry, replayed, again)
    record.take(replayed)
    expect(record.divergedFromStep(ref, again)).toMatchObject({
      message: expect.stringContaining('its line 2 already holds the result of review #1'),
      line: 2,
      remove: true,
    })
  })

  it('points at no other line when the same attempt is still to replay, or another attempt was replayed', () => {
    const [replayed, later, twin] = [result('review'), result('review', 2), result('review', 2)]
    const { record } = recordOf(replayed, later, twin)
    record.take(replayed)
    expect(record.divergedFromStep(ref, later)).toMatchObject({ line: 2, remove: false })
  })
})

describe('writing a record', () => {
  it('writes a line only once the one before it is written, under the id of its actor', async () => {
    const written: { actorId: ActorId; line: RecordLine }[] = []
    let release = () => {}
    const record = new ActorRecord(FIRST, {
      lines: [],
      write: (actorId, line) => {
        written.push({ actorId, line })
        return new Promise((resolve) => {
          release = resolve
        })
      },
    })

    void record.append(retry)
    void record.append(landed)
    const all = record.written()
    expect(await isSettled(all)).toBe(false)
    expect(written).toEqual([{ actorId: FIRST, line: retry }])

    release()
    expect(await isSettled(all)).toBe(false)
    expect(written.map(({ line }) => line)).toEqual([retry, landed])

    release()
    expect(await isSettled(all)).toBe(true)
  })

  it('writes a decision once, and none the record already holds', async () => {
    const { record, written } = recordOf(decided('old'))
    record.appendDecisions([decision('old'), decision('new')])
    record.appendDecisions([decision('old'), decision('new')])
    await record.written()
    expect(written).toEqual([decided('new')])
  })
})
