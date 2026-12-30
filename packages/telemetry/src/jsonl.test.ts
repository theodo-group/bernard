import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import timers from 'node:timers/promises'
import { AttemptId } from '@bernard/contracts/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waiting } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonlTelemetry } from './jsonl.ts'

const { stat } = fs
const afterStat: { once: (() => void) | undefined } = { once: undefined }

const IDENTITY = aRunIdentity()

const identityOf = (run: string) => aRunIdentity({ pid: Number(run.slice(6, 8)) })

let dir: string

beforeEach(() => {
  dir = tempFolder('bernard-telemetry-')
  // WARNING: the files of a worker share their modules, so `vi.mock` misses a jsonl.ts that an earlier file loaded, and stays for the later ones: Node's own exports are replaced instead.
  vi.spyOn(fs, 'stat').mockImplementation(async (...args: Parameters<typeof stat>) => {
    const stats = await stat(...args)
    const rewrite = afterStat.once
    afterStat.once = undefined
    rewrite?.()
    return stats
  })
  vi.spyOn(timers, 'setTimeout').mockImplementation((...[, value, options]) => timers.setImmediate(value, options))
  syncBuiltinESMExports()
})

afterEach(() => {
  vi.restoreAllMocks()
  syncBuiltinESMExports()
  vi.useRealTimers()
  afterStat.once = undefined
})

const MACHINES = {
  feature: { mermaid: 'stateDiagram-v2', definition: {} },
  tickets: { ticket: { mermaid: 'stateDiagram-v2', definition: {} } },
}

const snapshotAt = (value: string) => ({ status: 'active', value, context: {} })

describe('the JSON lines telemetry of a run', () => {
  it('names a run after the time it starts, apart from one another machine starts in the same second', () => {
    vi.useFakeTimers({ now: new Date('2026-10-28T14:56:25.185Z'), toFake: ['Date'] })
    const first = jsonlTelemetry(join(dir, 'first-machine')).start(IDENTITY)
    const second = jsonlTelemetry(join(dir, 'second-machine')).start(IDENTITY)

    expect(first.run).toMatch(/^20261028-145625185-[0-9a-f]{6}$/)
    expect(second.run).toMatch(/^20261028-145625185-[0-9a-f]{6}$/)
    expect(second.run).not.toBe(first.run)
  })

  it('lists the runs started in the same second newest first', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-28T14:56:25.100Z'), toFake: ['Date'] })
    const telemetry = jsonlTelemetry(dir)
    const started = Array.from({ length: 10 }, () => {
      const { run } = telemetry.start(IDENTITY)
      vi.advanceTimersByTime(1)
      return run
    })

    expect((await telemetry.runs()).map(({ run }) => run)).toEqual(started.toReversed())
  })

  it('writes the identity of a run before any line of it', async () => {
    const telemetry = jsonlTelemetry(dir)
    const { run } = telemetry.start(IDENTITY)

    expect(readdirSync(join(dir, run))).toEqual(['run.json'])
    expect(JSON.parse(readFileSync(join(dir, run, 'run.json'), 'utf8'))).toEqual(IDENTITY)
  })

  it('lists a run that never wrote, with its identity and the time it was written', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-02T08:30:00.000Z'), toFake: ['Date'] })
    const telemetry = jsonlTelemetry(dir)
    const { run } = telemetry.start(IDENTITY)

    expect(await telemetry.runs()).toEqual([{ ...IDENTITY, run, updatedAt: '2026-11-02T08:30:00.000Z' }])
  })

  it('reads back what a run wrote: its trace, its attempts, its machines and snapshots', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-28T14:56:25.185Z'), toFake: ['Date'] })
    const telemetry = jsonlTelemetry(dir)
    const run = telemetry.start(IDENTITY)
    run.append({ kind: 'trace' }, '{"type":"run.pipeline"}')
    run.append({ kind: 'attempt-log', attempt: AttemptId.parse('invoices-01/01-implement-1') }, 'Reading the plan')
    run.append(
      { kind: 'attempt-output', attempt: AttemptId.parse('invoices-01/01-implement-1') },
      '{"type":"assistant"}',
    )
    run.machines(MACHINES)
    run.snapshot('ticket-01', snapshotAt('implement'))
    run.snapshot('ticket-01', snapshotAt('validate'))

    expect(await telemetry.read(run.run, { kind: 'trace' })).toEqual(['{"type":"run.pipeline"}'])
    expect(
      await telemetry.read(run.run, { kind: 'attempt-log', attempt: AttemptId.parse('invoices-01/01-implement-1') }),
    ).toEqual(['2026-10-28T14:56:25.185Z Reading the plan'])
    expect(
      await telemetry.read(run.run, { kind: 'attempt-output', attempt: AttemptId.parse('invoices-01/01-implement-1') }),
    ).toEqual(['{"type":"assistant"}'])
    expect(await telemetry.machines(run.run)).toEqual(MACHINES)
    expect(await telemetry.snapshots(run.run)).toEqual({ 'ticket-01': snapshotAt('validate') })
  })

  it('stamps each line of a multi-line attempt-log entry with the same time', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-28T14:56:25.185Z'), toFake: ['Date'] })
    const telemetry = jsonlTelemetry(dir)
    const run = telemetry.start(IDENTITY)
    const attempt = AttemptId.parse('invoices-01/01-implement-1')
    run.append({ kind: 'attempt-log', attempt }, "I'll run the tests.\n→ Bash#b1 pnpm test")

    expect(await telemetry.read(run.run, { kind: 'attempt-log', attempt })).toEqual([
      "2026-10-28T14:56:25.185Z I'll run the tests.",
      '2026-10-28T14:56:25.185Z → Bash#b1 pnpm test',
    ])
  })

  it('starts a run whose folder cannot be written, and fails its first line', () => {
    writeFileSync(join(dir, 'file'), '')
    const run = jsonlTelemetry(join(dir, 'file', 'runs')).start(IDENTITY)

    expect(() => run.append({ kind: 'trace' }, '{}')).toThrow()
  })

  it('lists the runs that have an identity, newest first, with or without a trace', async () => {
    const at = new Date('2026-10-28T10:00:00.000Z')
    for (const run of ['20261027-090000', '20261028-090000', '20261026-090000']) {
      mkdirSync(join(dir, run))
      writeFileSync(join(dir, run, 'run.json'), JSON.stringify(identityOf(run)))
      utimesSync(join(dir, run), at, at)
    }
    writeFileSync(join(dir, '20261026-090000', 'events.jsonl'), '{}\n')
    utimesSync(join(dir, '20261026-090000', 'events.jsonl'), at, at)
    utimesSync(join(dir, '20261026-090000'), at, at)

    expect(await jsonlTelemetry(dir).runs()).toEqual([
      { ...identityOf('20261028-090000'), run: '20261028-090000', updatedAt: '2026-10-28T10:00:00.000Z' },
      { ...identityOf('20261027-090000'), run: '20261027-090000', updatedAt: '2026-10-28T10:00:00.000Z' },
      { ...identityOf('20261026-090000'), run: '20261026-090000', updatedAt: '2026-10-28T10:00:00.000Z' },
    ])
    expect(await jsonlTelemetry(join(dir, 'none')).runs()).toEqual([])
  })

  it('skips a folder without a valid run.json, and lists the others', async () => {
    mkdirSync(join(dir, '20261029-090000'))
    mkdirSync(join(dir, '20261030-090000'))
    writeFileSync(join(dir, '20261030-090000', 'run.json'), '{ not json')
    mkdirSync(join(dir, '20261031-090000'))
    writeFileSync(join(dir, '20261031-090000', 'run.json'), JSON.stringify({ ...IDENTITY, command: 'launch' }))
    mkdirSync(join(dir, '20261028-090000'))
    writeFileSync(join(dir, '20261028-090000', 'events.jsonl'), '{}\n')
    mkdirSync(join(dir, '20261027-090000', 'events.jsonl'), { recursive: true })
    const telemetry = jsonlTelemetry(dir)
    const { run } = telemetry.start(IDENTITY)

    expect((await telemetry.runs()).map((listed) => listed.run)).toEqual([run])
  })

  it('dates a run by its last write, an attempt’s output included', async () => {
    const telemetry = jsonlTelemetry(dir)
    const writer = telemetry.start(IDENTITY)
    writer.append({ kind: 'trace' }, '{}')
    const long = new Date(Date.now() - 60 * 60_000)
    utimesSync(join(dir, writer.run), long, long)

    writer.append({ kind: 'attempt-output', attempt: AttemptId.parse('invoices-01/01-implement-1') }, '{}')

    const [listed] = await telemetry.runs()
    expect(new Date(listed?.updatedAt ?? 0).getTime()).toBeGreaterThan(long.getTime())
  })

  it('dates a run by its trace when the trace was edited by hand, out of a writer', async () => {
    const telemetry = jsonlTelemetry(dir)
    const writer = telemetry.start(IDENTITY)
    writer.append({ kind: 'trace' }, '{}')
    const long = new Date(Date.now() - 60 * 60_000)
    utimesSync(join(dir, writer.run, 'events.jsonl'), long, long)
    utimesSync(join(dir, writer.run), long, long)

    appendFileSync(join(dir, writer.run, 'events.jsonl'), '{}\n')

    const [listed] = await telemetry.runs()
    expect(new Date(listed?.updatedAt ?? 0).getTime()).toBeGreaterThan(long.getTime())
  })

  it('replaces a snapshot whole, leaving no half-written file behind', async () => {
    const telemetry = jsonlTelemetry(dir)
    const writer = telemetry.start(IDENTITY)
    writer.snapshot('feature', snapshotAt('tickets'))
    writer.snapshot('feature', snapshotAt('delivering'))

    expect(readdirSync(join(dir, writer.run, 'snapshots'))).toEqual(['feature.json'])
    expect(await telemetry.snapshots(writer.run)).toEqual({ feature: snapshotAt('delivering') })
  })

  it('follows a trace rewritten whole while it is read, and loses none of its lines', async () => {
    const telemetry = jsonlTelemetry(dir)
    const writer = telemetry.start(IDENTITY)
    const trace = join(dir, writer.run, 'events.jsonl')
    writeFileSync(trace, '{"n":1}\n{"n":2}\n')
    afterStat.once = () => {
      rmSync(trace)
      writeFileSync(trace, '{"n":1}\n')
    }
    const aborter = new AbortController()
    const read: string[] = []
    await waiting(
      () => `the third line of the trace, having read ${read}`,
      async (stopped) => {
        const signal = AbortSignal.any([aborter.signal, stopped])
        for await (const line of telemetry.follow(writer.run, { stream: { kind: 'trace' }, signal }) ?? []) {
          read.push(line)
          if (read.length === 1) {
            writeFileSync(trace, '{"n":1}\n{"n":2}\n{"n":3}\n')
          }
          if (read.length === 3) {
            aborter.abort()
          }
        }
      },
    )

    expect(read).toEqual(['{"n":1}', '{"n":2}', '{"n":3}'])
  })

  it('follows a line written in two parts, cut inside a character, as one', async () => {
    const telemetry = jsonlTelemetry(dir)
    const writer = telemetry.start(IDENTITY)
    const trace = join(dir, writer.run, 'events.jsonl')
    const line = Buffer.from('{"name":"café"}\n')
    const cut = line.indexOf('é') + 1
    writeFileSync(trace, line.subarray(0, cut))
    afterStat.once = () => appendFileSync(trace, line.subarray(cut))
    const aborter = new AbortController()
    const read: string[] = []
    for await (const each of telemetry.follow(writer.run, { stream: { kind: 'trace' }, signal: aborter.signal }) ??
      []) {
      read.push(each)
      aborter.abort()
    }

    expect(read).toEqual(['{"name":"café"}'])
  })

  it('tells a stream or machines a run never wrote from empty ones', async () => {
    const telemetry = jsonlTelemetry(dir)
    const { run } = telemetry.start(IDENTITY)

    expect(await telemetry.read(run, { kind: 'trace' })).toBeUndefined()
    expect(await telemetry.machines(run)).toBeUndefined()
    expect(await telemetry.snapshots(run)).toEqual({})
  })

  it('refuses a name that could leave the folder of the runs', async () => {
    const telemetry = jsonlTelemetry(join(dir, 'runs'))
    const run = telemetry.start(IDENTITY)
    // Files above the runs, and in a hidden folder among them, that each probe below would read without the check.
    writeFileSync(join(dir, 'secret.log'), 'secret\n')
    writeFileSync(join(dir, 'events.jsonl'), 'secret\n')
    writeFileSync(join(dir, 'machines.json'), JSON.stringify(MACHINES))
    mkdirSync(join(dir, 'snapshots'))
    writeFileSync(join(dir, 'snapshots', 'feature.json'), JSON.stringify(snapshotAt('secret')))
    mkdirSync(join(dir, 'runs', run.run), { recursive: true })
    writeFileSync(join(dir, 'runs', run.run, 'secret.log'), 'secret\n')
    mkdirSync(join(dir, 'runs', '.hidden', 'snapshots'), { recursive: true })
    writeFileSync(join(dir, 'runs', '.hidden', 'snapshots', 'feature.json'), JSON.stringify(snapshotAt('secret')))
    const signal = new AbortController().signal

    expect(await telemetry.read('..', { kind: 'attempt-log', attempt: AttemptId.parse('../secret') })).toBeUndefined()
    expect(await telemetry.read('..', { kind: 'trace' })).toBeUndefined()
    expect(
      await telemetry.read(run.run, { kind: 'attempt-log', attempt: AttemptId.parse('../secret') }),
    ).toBeUndefined()
    expect(
      await telemetry.read(run.run, { kind: 'attempt-log', attempt: AttemptId.parse('invoices-01') }),
    ).toBeUndefined()
    expect(telemetry.follow('..', { stream: { kind: 'trace' }, signal })).toBeUndefined()
    expect(await telemetry.machines('..')).toBeUndefined()
    expect(await telemetry.snapshots('..')).toEqual({})
    expect(await telemetry.snapshots('.hidden')).toEqual({})
    expect(() => run.append({ kind: 'attempt-log', attempt: AttemptId.parse('../escape') }, 'line')).toThrow()
    expect(() => run.snapshot('../ticket', snapshotAt('implement'))).toThrow()
    expect(readFileSync(join(dir, 'secret.log'), 'utf8')).toBe('secret\n')
  })
})
