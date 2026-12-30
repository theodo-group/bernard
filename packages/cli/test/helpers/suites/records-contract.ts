import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { id } from '@bernard/testing/ids'
import { describe, expect, it, vi } from 'vitest'
import type { RecordsPort } from '#cli/records/port.ts'
import { SECRET } from '#cli-test/helpers/fakes/secrets.ts'
import { filesOf } from '#cli-test/helpers/records/record-files.ts'

export const feature = FeatureName.parse('demo')
export const other = FeatureName.parse('invoices')
export const step = StepId.parse('implement')
export const featureActorId = new ActorId(feature)
export const first = ActorId.forTicket(feature, id.FIRST_TICKET)
export const second = ActorId.forTicket(feature, TicketId.parse('02'))
const ATTEMPT_DIR = 'docs/features/demo/.pipeline/01/implement-1'

export const result = (attempt: number, error = 'none'): RecordLine => ({
  kind: 'result',
  step,
  attempt,
  outcome: { result: 'failed', decisions: [], error },
})

const handoff = (text: string) => filesOf({ [`${ATTEMPT_DIR}/handoff.json`]: text })

export const attemptsOf = (log: string | undefined) =>
  (log ?? '')
    .trim()
    .split('\n')
    .map((text) => JSON.parse(text).attempt)

/** What an adapter gives the suite: a records port on an empty store, and a way to make its writes fail. */
export interface RecordsFixture {
  records: RecordsPort
  failWrites: () => void | Promise<void>
  /** What the error of a write that failed says. */
  writeError: RegExp
  stored: (actorId: ActorId) => Promise<string>
  paths: () => Promise<string[]>
}

/** The secret the port redacts, and the fatal errors it reports. */
export interface RecordsPortSetup {
  secret: { name: string; value: string }
  onFatal: (error: Error) => void
}

/** What every records adapter promises (ADR-0063), whatever its store. */
export function describeRecordsPort(name: string, setup: (context: RecordsPortSetup) => Promise<RecordsFixture>) {
  const fixture = (onFatal: (error: Error) => void = () => {}) =>
    setup({ secret: { name: 'TOKEN', value: SECRET }, onFatal })

  describe(`the records port of ${name}`, () => {
    it('reads back the lines appended to a feature and to a ticket', async () => {
      const { records } = await fixture()

      await records.append(first, { line: result(1) })
      await records.append(first, { line: result(2) })
      await records.append(featureActorId, { line: result(3) })
      await records.settled()

      expect(attemptsOf(await records.read(first))).toEqual([1, 2])
      expect(attemptsOf(await records.read(featureActorId))).toEqual([3])
      expect(await records.read(second)).toBeUndefined()
      expect(await records.read(new ActorId(other))).toBeUndefined()
    })

    it('lists the tickets of a feature that have a log', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1) })
      await records.append(featureActorId, { line: result(1) })
      await records.append(ActorId.forTicket(other, id.FIRST_TICKET), { line: result(1) })
      await records.settled()

      expect(await records.tickets(feature)).toEqual([id.FIRST_TICKET])
      expect(await records.tickets(FeatureName.parse('nothing'))).toEqual([])
    })

    it('lists only the features that have a feature log', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1) })
      await records.append(featureActorId, { line: result(1) })
      await records.append(new ActorId(other), { line: result(1) })
      await records.append(ActorId.forTicket(FeatureName.parse('ticketsonly'), id.FIRST_TICKET), { line: result(1) })
      await records.settled()

      expect((await records.features()).sort()).toEqual([feature, other])
    })

    it('reads each feature’s own log, never its tickets’', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1) })
      await records.append(featureActorId, { line: result(2) })
      await records.append(featureActorId, { line: result(3) })
      await records.append(new ActorId(other), { line: result(1) })
      await records.settled()

      const all = await records.all()

      expect(all.map(({ feature, record }) => [feature, attemptsOf(record)]).sort()).toEqual([
        [feature, [2, 3]],
        [other, [1]],
      ])
    })

    it('reads the handoff of an attempt, and an attempt with no handoff as an empty text', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1), files: handoff('{"a":1}') })
      await records.settled()

      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('{"a":1}')
      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 2 }))).toBe('')
      expect(await records.readAttempt(new AttemptRef(second, { step, attempt: 1 }))).toBe('')
    })

    it('replaces the files of a resumed attempt with the files of its new run', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1), files: handoff('{"run":1}') })
      await records.settled()

      await records.append(first, { line: result(1), files: handoff('{"run":2}') })
      await records.settled()

      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('{"run":2}')
    })

    it('clears the records of one feature and leaves another’s', async () => {
      const { records } = await fixture()
      await records.append(first, { line: result(1), files: handoff('{"a":1}') })
      await records.append(featureActorId, { line: result(1) })
      await records.append(new ActorId(other), { line: result(1) })
      await records.settled()

      await records.clear(feature)
      await records.settled()

      expect(await records.read(first)).toBeUndefined()
      expect(await records.read(featureActorId)).toBeUndefined()
      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('')
      expect(await records.tickets(feature)).toEqual([])
      expect(await records.features()).toEqual([other])
      expect(attemptsOf(await records.read(new ActorId(other)))).toEqual([1])
    })

    it('clears the records after the writes that are pending when it is called', async () => {
      const { records } = await fixture()
      const pending = [
        records.append(first, { line: result(1), files: handoff('{"a":1}') }),
        records.append(featureActorId, { line: result(1) }),
      ]

      await records.clear(feature)
      await Promise.all(pending)
      await records.settled()

      expect(await records.read(first)).toBeUndefined()
      expect(await records.read(featureActorId)).toBeUndefined()
      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('')
      expect(await records.tickets(feature)).toEqual([])
    })

    it('redacts a secret in a line', async () => {
      const { records, stored } = await fixture()

      await records.append(first, { line: result(1, `failed with ${SECRET}`) })
      await records.settled()

      for (const log of [await records.read(first), await stored(first)]) {
        expect(log).toContain('[REDACTED:TOKEN]')
        expect(log).not.toContain(SECRET)
      }
    })

    it.each([
      ['in a file', { [`${ATTEMPT_DIR}/handoff.json`]: SECRET }],
      ['in a file name', { [`${ATTEMPT_DIR}/${SECRET}.txt`]: 'x' }],
    ])('refuses a secret %s, stores nothing and stops the run', async (_, files) => {
      const onFatal = vi.fn()
      const { records, paths } = await fixture(onFatal)

      await expect(records.append(first, { line: result(1), files: filesOf(files) })).rejects.toThrow(
        /matches the rule TOKEN/,
      )
      await records.settled()

      expect(onFatal).toHaveBeenCalledTimes(1)
      expect(await records.read(first)).toBeUndefined()
      expect(await records.tickets(feature)).toEqual([])
      expect(await records.readAttempt(new AttemptRef(first, { step, attempt: 1 }))).toBe('')
      expect(await paths()).toEqual([])
      await records.append(first, { line: result(1) })
      await records.settled()
      expect(attemptsOf(await records.read(first))).toEqual([1])
      expect(await paths()).toEqual(['docs/features/demo/.pipeline/01/log.jsonl'])
    })

    it('keeps both logs complete and in order when two tickets append 20 lines each at once', async () => {
      const { records } = await fixture()
      const lines = Array.from({ length: 20 }, (_, index) => index + 1)

      await Promise.all(
        [first, second].map(async (actorId) => {
          for (const attempt of lines) {
            await records.append(actorId, { line: result(attempt) })
          }
        }),
      )
      await records.settled()

      for (const actorId of [first, second]) {
        expect(attemptsOf(await records.read(actorId))).toEqual(lines)
      }
    })

    it('waits for the writes that are pending when it is asked to settle', async () => {
      const { records, stored } = await fixture()

      await records.append(first, { line: result(1) })
      await records.append(first, { line: result(2) })
      await records.settled()

      expect(attemptsOf(await stored(first))).toEqual([1, 2])
    })

    it('fails to settle after a write that did not land', async () => {
      const { records, failWrites, writeError } = await fixture()
      await failWrites()

      await records.append(first, { line: result(1) }).catch(() => undefined)

      await expect(records.settled()).rejects.toThrow(writeError)
    })
  })
}
