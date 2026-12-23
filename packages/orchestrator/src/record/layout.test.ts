import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import {
  attemptOfPath,
  featureOfRecordLog,
  latestHandoff,
  parseRecord,
  type RecordLine,
  recordDir,
  recordLog,
  ticketOfRecordLog,
} from './layout.ts'

describe('record folders', () => {
  it('puts a ticket record inside its feature', () => {
    expect(recordDir('docs/features', ActorId.forTicket(FeatureName.parse('login'), TicketId.parse('t-1')))).toBe(
      'docs/features/login/.pipeline/t-1',
    )
  })
})

describe('record logs', () => {
  it('names the feature of a feature’s own record log', () => {
    expect(
      featureOfRecordLog('docs/features', recordLog('docs/features', new ActorId(FeatureName.parse('login')))),
    ).toBe('login')
  })

  it.each([
    'docs/features/login/.pipeline/01/log.jsonl',
    'docs/features/login/.pipeline/feature/handoff.json',
    'docs/features/a/b/.pipeline/feature/log.jsonl',
    'other/login/.pipeline/feature/log.jsonl',
  ])('names no feature for %s', (path) => {
    expect(featureOfRecordLog('docs/features', path)).toBeUndefined()
  })

  it('names the ticket of a ticket’s record log', () => {
    const feature = FeatureName.parse('login')
    const path = recordLog('docs/features', ActorId.forTicket(feature, TicketId.parse('t-1')))
    expect(ticketOfRecordLog('docs/features', { actorId: new ActorId(feature), path })).toBe('t-1')
  })

  it.each([
    'docs/features/login/.pipeline/feature/log.jsonl',
    'docs/features/login/.pipeline/t-1/handoff.json',
    'docs/features/login/.pipeline/a/b/log.jsonl',
    'docs/features/other/.pipeline/t-1/log.jsonl',
  ])('names no ticket for %s', (path) => {
    expect(
      ticketOfRecordLog('docs/features', { actorId: new ActorId(FeatureName.parse('login')), path }),
    ).toBeUndefined()
  })
})

describe('reading a record', () => {
  const start = JSON.stringify({ kind: 'start', name: 'default', pipeline: {} })
  const tickets = JSON.stringify({
    kind: 'result',
    step: StepId.parse('tickets'),
    attempt: 1,
    outcome: {
      result: 'passed',
      decisions: [],
      tickets: [
        { id: id.FIRST_TICKET, dependsOn: [] },
        { id: id.SECOND_TICKET, dependsOn: [] },
      ],
    },
  })

  it('replays the pull request mode of the pipeline a record started on', () => {
    const pipeline = aPipeline({ delivery: { pullRequests: 'per-ticket' } })
    const line = JSON.stringify({ kind: 'start', name: 'default', pipeline })
    const [started] = parseRecord(`${line}\n`, new ActorId(FeatureName.parse('login')))
    expect(started).toMatchObject({ kind: 'start', pipeline: { delivery: { pullRequests: 'per-ticket' } } })
  })

  it('parses a record’s lines to branded identifiers', () => {
    const actorId = new ActorId(FeatureName.parse('login'))
    const [, result] = parseRecord(`${start}\n${tickets}\n`, actorId)
    const expected: RecordLine = {
      kind: 'result',
      step: StepId.parse('tickets'),
      attempt: 1,
      outcome: {
        result: 'passed',
        decisions: [],
        tickets: [
          { id: id.FIRST_TICKET, dependsOn: [] },
          { id: id.SECOND_TICKET, dependsOn: [] },
        ],
      },
    }
    expect(result).toEqual(expected)
  })

  it('refuses a line that does not parse, naming the record’s file, the line and the field', () => {
    const actorId = ActorId.forTicket(FeatureName.parse('login'), id.FIRST_TICKET)
    const crash = JSON.stringify({ kind: 'crash', step: 'Not A Step', attempt: 1, error: 'boom' })
    expect(() => parseRecord(`${start}\n${crash}\n`, actorId)).toThrow(
      /<features>\/login\/\.pipeline\/01\/log\.jsonl, line 2, does not parse:\n.*\n {2}→ at step/,
    )
  })

  it('refuses a line that is not JSON, naming the record’s file and the line', () => {
    expect(() => parseRecord(`${start}\n{`, new ActorId(FeatureName.parse('login')))).toThrow(
      '<features>/login/.pipeline/feature/log.jsonl, line 2, is not JSON',
    )
  })

  describe('attemptOfPath', () => {
    const actorId = ActorId.forTicket(FeatureName.parse('login'), id.FIRST_TICKET)
    const folder = recordDir('docs/features', actorId)

    it('reads the step and attempt of a file in the folder of an attempt', () => {
      expect(attemptOfPath('docs/features', { actorId, path: `${folder}/code-review-12/handoff.json` })).toStrictEqual(
        new AttemptRef(actorId, { step: StepId.parse('code-review'), attempt: 12 }),
      )
    })

    it.each([
      ['another record', 'docs/features/login/.pipeline/02/implement-1/handoff.json'],
      ['a file beside the attempt folders', 'docs/features/login/.pipeline/01/notes.txt'],
      ['a file in a folder that names no attempt', 'docs/features/login/.pipeline/01/notes/x.txt'],
      ['the record folder itself', 'docs/features/login/.pipeline/01'],
      ['an attempt folder with no file in it', 'docs/features/login/.pipeline/01/implement-1'],
    ])('is undefined for %s', (_, path) => {
      expect(attemptOfPath('docs/features', { actorId, path })).toBeUndefined()
    })
  })
})

describe('the latest handoff of a step of a segment call', () => {
  const describing = { call: 'ready-for-review', step: 'describe' }

  it('is the handoff file of the highest attempt, by number and not by name', () => {
    const folders = ['ready-for-review--describe-9', 'ready-for-review--describe-10', 'ready-for-review--describe-2']
    expect(latestHandoff(folders, describing)).toBe('ready-for-review--describe-10/handoff.json')
  })

  it('leaves out the other steps of the call, the same step of another call and what names no attempt', () => {
    const folders = [
      'ready-for-review--describe-1',
      'ready-for-review--publish-4',
      'review--describe-7',
      'describe-8',
      'ready-for-review--describe-again-5',
      'ready-for-review--describe-x',
      'log.jsonl',
    ]
    expect(latestHandoff(folders, describing)).toBe('ready-for-review--describe-1/handoff.json')
  })

  it('is undefined when the step has no attempt in the record', () => {
    expect(latestHandoff(['ready-for-review--publish-1', 'implement-2'], describing)).toBeUndefined()
    expect(latestHandoff([], describing)).toBeUndefined()
  })
})
