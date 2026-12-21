import { FeatureName, StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import type { RecordLine, RecordOwner } from '#orchestrator/record/layout.ts'
import {
  lastPassedTicketsAttempt,
  readRecords,
  startOf,
  ticketsOf,
  trackedKeys,
  trackerKeysOf,
} from '#orchestrator/records.ts'
import type { StepOutcome } from '#orchestrator/step/step.ts'

describe('reading records', () => {
  const start = JSON.stringify({ kind: 'start', name: 'default', pipeline: {} })
  const tickets = JSON.stringify({
    kind: 'result',
    step: StepId.parse('tickets'),
    attempt: 1,
    outcome: {
      result: 'passed',
      openQuestions: [],
      tickets: [
        { id: id.FIRST_TICKET, dependsOn: [] },
        { id: id.SECOND_TICKET, dependsOn: [] },
      ],
    },
  })

  it('reads the feature’s record, then each of its tickets’', async () => {
    const read: RecordOwner[] = []
    const records = await readRecords(FeatureName.parse('login'), async (owner) => {
      read.push(owner)
      if (owner.ticket === undefined) {
        return `${start}\n${tickets}\n`
      }
      return owner.ticket === '01' ? `${start}\n` : undefined
    })
    expect(read).toEqual([
      { feature: 'login' },
      { feature: 'login', ticket: id.FIRST_TICKET },
      { feature: 'login', ticket: id.SECOND_TICKET },
    ])
    expect(records?.tickets).toEqual({
      '01': [{ kind: 'start', name: 'default', pipeline: PipelineSchema.parse({}) }],
      '02': [],
    })
  })

  it.each([undefined, ' \n'])('gives no records for a feature without a record (%j)', async (text) => {
    expect(await readRecords(FeatureName.parse('login'), async () => text)).toBeUndefined()
  })
})

describe('what a feature starts from', () => {
  const feature = FeatureName.parse('login')
  const start = { kind: 'start', name: 'default', pipeline: aPipeline({}) } as const

  it('reads back the factory version and overlay commit the feature started with', () => {
    const factory = { version: '0.4.0', overlay: '3f2a9c0d1e4b5a6978a1b2c3d4e5f60718293a4b' }
    expect(startOf(feature, { feature: [{ ...start, factory }], tickets: {} })).toEqual({
      name: 'default',
      pipeline: start.pipeline,
      factory,
    })
  })

  it('reads no factory from a start line written before it was kept', () => {
    expect(startOf(feature, { feature: [start], tickets: {} })).toEqual({ name: 'default', pipeline: start.pipeline })
  })
})

describe('the tickets a feature’s record lists', () => {
  const result = (outcome: StepOutcome): RecordLine => ({
    kind: 'result',
    step: StepId.parse('tickets'),
    attempt: 1,
    outcome,
  })

  it('reads the tickets of the last passed tickets step', () => {
    const passed = result({
      result: 'passed',
      openQuestions: [],
      tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }],
    })
    const failed = result({ result: 'failed', openQuestions: [] })
    expect(ticketsOf([passed, failed])).toEqual(['01'])
  })

  it('refuses a passed tickets step without tickets', () => {
    expect(() => ticketsOf([result({ result: 'passed', openQuestions: [] })])).toThrow('without tickets')
  })
})

describe('the tickets attempt that created the tickets', () => {
  const tickets = (attempt: number, outcome: StepOutcome): RecordLine => ({
    kind: 'result',
    step: StepId.parse('tickets'),
    attempt,
    outcome,
  })
  const created = [{ id: id.FIRST_TICKET, dependsOn: [] }]

  it('is the last passed tickets attempt, not a later one that failed', () => {
    const record = [
      tickets(1, { result: 'failed', openQuestions: [] }),
      tickets(2, { result: 'passed', openQuestions: [], tickets: created }),
      tickets(3, { result: 'failed', openQuestions: [] }),
    ]
    expect(lastPassedTicketsAttempt(record)).toEqual({ attempt: 2, tickets: created })
  })

  it('is none when no tickets attempt passed', () => {
    expect(lastPassedTicketsAttempt([tickets(1, { result: 'failed', openQuestions: [] })])).toBeUndefined()
  })
})

describe('the tracker keys of a record', () => {
  const start = (trackerKey?: string): RecordLine => ({
    kind: 'start',
    name: 'default',
    pipeline: aPipeline({}),
    ...(trackerKey !== undefined && { trackerKey }),
  })
  const tracked = (ticket: typeof id.FIRST_TICKET, trackerKey: string): RecordLine => ({
    kind: 'tracked',
    ticket,
    trackerKey,
  })

  it('returns the tracked lines’ keys by ticket', () => {
    expect(trackedKeys([start(), tracked(id.FIRST_TICKET, 'EXP-5'), tracked(id.SECOND_TICKET, 'EXP-6')])).toEqual({
      [id.FIRST_TICKET]: 'EXP-5',
      [id.SECOND_TICKET]: 'EXP-6',
    })
  })

  it('returns no key for a record without a tracked line', () => {
    expect(trackedKeys([start()])).toEqual({})
  })

  it('includes the tracked keys beside the feature’s own', () => {
    expect(trackerKeysOf({ start: { trackerKey: 'EXP-1' }, lines: [tracked(id.FIRST_TICKET, 'EXP-5')] })).toEqual([
      'EXP-1',
      'EXP-5',
    ])
  })
})
