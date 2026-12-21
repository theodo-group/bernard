import { appendFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AttemptId } from '@bernard/contracts/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { beforeEach, describe, expect, it } from 'vitest'
import { jsonlTelemetry } from '#telemetry/jsonl.ts'

const IDENTITY = aRunIdentity()

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bernard-telemetry-'))
})

/** The first `count` lines a stream yields, then stops following it. */
async function take(
  lines: AsyncIterable<string> | undefined,
  { count, abort }: { count: number; abort: AbortController },
) {
  const taken: string[] = []
  if (lines === undefined) {
    return taken
  }
  for await (const line of lines) {
    taken.push(line)
    if (taken.length === count) {
      abort.abort()
    }
  }
  return taken
}

describe('following a run as it is written', () => {
  it('streams the lines of a trace from the first, then each one appended, until the viewer stops', async () => {
    const telemetry = jsonlTelemetry(dir)
    const run = telemetry.start(IDENTITY)
    run.append({ kind: 'trace' }, 'one')
    const abort = new AbortController()
    const following = take(telemetry.follow(run.run, { stream: { kind: 'trace' }, signal: abort.signal }), {
      count: 3,
      abort,
    })
    appendFileSync(join(dir, run.run, 'events.jsonl'), 'two\nthr')
    await new Promise((resolve) => setTimeout(resolve, 900))
    appendFileSync(join(dir, run.run, 'events.jsonl'), 'ee\n')

    expect(await following).toEqual(['one', 'two', 'three'])
  })

  it('keeps a character whole when a read ends inside it', async () => {
    const telemetry = jsonlTelemetry(dir)
    const run = telemetry.start(IDENTITY)
    run.append({ kind: 'trace' }, 'start')
    const abort = new AbortController()
    const following = take(telemetry.follow(run.run, { stream: { kind: 'trace' }, signal: abort.signal }), {
      count: 2,
      abort,
    })
    const line = Buffer.from('déjà vu\n')
    // `é` is two bytes: the first read ends after its first one.
    appendFileSync(join(dir, run.run, 'events.jsonl'), line.subarray(0, 2))
    await new Promise((resolve) => setTimeout(resolve, 900))
    appendFileSync(join(dir, run.run, 'events.jsonl'), line.subarray(2))

    expect(await following).toEqual(['start', 'déjà vu'])
  })

  it('waits for an attempt log that is not written yet', async () => {
    const telemetry = jsonlTelemetry(dir)
    const run = telemetry.start(IDENTITY)
    const attemptLog = { kind: 'attempt-log', attempt: AttemptId.parse('invoices-01/02-validate-1') } as const
    const abort = new AbortController()
    const following = take(telemetry.follow(run.run, { stream: attemptLog, signal: abort.signal }), { count: 1, abort })
    run.append(attemptLog, 'Validating')

    expect(await following).toEqual([expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\S+Z Validating$/)])
  })
})
