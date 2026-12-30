import { utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { createLaunches } from './launches.ts'

const OTHER_FEATURE = FeatureName.parse('payroll')

const ended = () => {
  let end: (code: number) => void = () => {}
  const promise = new Promise<number>((resolve) => {
    end = resolve
  })
  return { promise, end }
}

const clock = (start: string) => {
  let time = Date.parse(start)
  return { now: () => new Date(time), pass: (ms: number) => (time += ms) }
}

const progressLog = () => join(tempFolder('launches-'), 'progress.log')

const write = (log: string, lines: string[]) => writeFileSync(log, lines.map((line) => `${line}\n`).join(''))

describe('createLaunches', () => {
  it('lists a launch checking, then spawning and booting with the tail of its progress log', () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    const steps = launches.begin('l1', { command: 'run', feature: id.FEATURE })
    expect(launches.list([])).toEqual([
      {
        id: 'l1',
        command: 'run',
        feature: 'invoices',
        state: 'checking',
        at: { checking: '2026-11-17T10:00:00.000Z' },
        log: [],
      },
    ])

    time.pass(2_000)
    const log = progressLog()
    steps.spawning(id.FEATURE, log)
    write(
      log,
      Array.from({ length: 60 }, (_, line) => `line ${line}`),
    )
    time.pass(1_000)
    steps.booting(4242, ended().promise)

    const [booting] = launches.list([])
    expect(booting).toMatchObject({
      state: 'booting',
      pid: 4242,
      at: {
        checking: '2026-11-17T10:00:00.000Z',
        spawning: '2026-11-17T10:00:02.000Z',
        booting: '2026-11-17T10:00:03.000Z',
      },
    })
    expect(booting?.log).toEqual(Array.from({ length: 50 }, (_, line) => `line ${line + 10}`))
  })

  it('marks a booting launch started on the run of its feature that has its pid, not on one started in a terminal', () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    launches.begin('l1', { command: 'resume', feature: id.FEATURE }).booting(4242, ended().promise)
    const earlier = { id: 'run-0', feature: id.FEATURE, startedAt: '2026-11-17T09:00:00.000Z', pid: 1 }
    const other = { id: 'run-1', feature: OTHER_FEATURE, startedAt: '2026-11-17T10:00:05.000Z', pid: 4242 }
    const terminal = { id: 'run-3', feature: id.FEATURE, startedAt: '2026-11-17T10:00:20.000Z', pid: 9999 }

    expect(launches.list([earlier, other, terminal])).toMatchObject([{ state: 'booting' }])

    const started = { id: 'run-2', feature: id.FEATURE, startedAt: '2026-11-17T10:00:12.000Z', pid: 4242 }
    expect(launches.list([terminal, started, earlier])).toMatchObject([
      { state: 'started', run: 'run-2', at: { started: '2026-11-17T10:00:12.000Z' } },
    ])
  })

  it('fails a booting launch without a pid by its exit, whatever runs are listed', async () => {
    const launches = createLaunches()
    const process = ended()
    launches.begin('l1', { command: 'run', feature: id.FEATURE }).booting(undefined, process.promise)
    process.end(2)
    await process.promise

    const run = { id: 'run-1', feature: id.FEATURE, startedAt: '2026-11-17T10:00:01.000Z', pid: 4242 }
    expect(launches.list([run])).toMatchObject([{ state: 'failed', code: 2 }])
  })

  it('marks a launch failed, with its exit code, once its process ends before its run opens', async () => {
    const launches = createLaunches()
    const process = ended()
    const steps = launches.begin('l1', { command: 'run', feature: id.FEATURE })
    const log = progressLog()
    steps.spawning(id.FEATURE, log)
    write(log, ['✗ CLAUDE_CODE_OAUTH_TOKEN is rejected'])
    steps.booting(4242, process.promise)

    process.end(1)
    await process.promise

    const terminal = { id: 'run-9', feature: id.FEATURE, startedAt: '2026-11-17T10:00:20.000Z', pid: 9999 }
    expect(launches.list([terminal])).toMatchObject([
      { state: 'failed', code: 1, log: ['✗ CLAUDE_CODE_OAUTH_TOKEN is rejected'] },
    ])
  })

  it('fails a launch at the start of its process, with its exit code and output, when its run session ends at once', () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    const steps = launches.begin('l1', { command: 'resume', feature: id.FEATURE })
    time.pass(10_000)
    steps.spawning(id.FEATURE, progressLog())
    time.pass(2_000)
    steps.failed(2, "✗ Unknown option '--foreground'\n\nUsage: bernard <command>\n")

    expect(launches.list([])).toEqual([
      {
        id: 'l1',
        command: 'resume',
        feature: 'invoices',
        state: 'failed',
        code: 2,
        at: {
          checking: '2026-11-17T10:00:00.000Z',
          spawning: '2026-11-17T10:00:10.000Z',
          failed: '2026-11-17T10:00:12.000Z',
        },
        log: ["✗ Unknown option '--foreground'", 'Usage: bernard <command>'],
      },
    ])
  })

  it('shows none of the output its feature’s progress log held as the process started, nor the rest of it, and all once the process rewrites it', () => {
    const launches = createLaunches(clock('2026-11-17T10:00:00.000Z').now)
    const steps = launches.begin('l1', { command: 'resume', feature: id.FEATURE })
    const log = progressLog()
    write(log, ['resuming invoices'])
    const later = new Date('2026-11-17T10:05:00.000Z')
    utimesSync(log, later, later)
    steps.spawning(id.FEATURE, log)

    expect(launches.list([])).toMatchObject([{ state: 'spawning', log: [] }])

    write(log, ['resuming invoices', '✗ the previous launch failed'])
    expect(launches.list([])).toMatchObject([{ state: 'spawning', log: [] }])

    write(log, ['resuming invoices again'])
    expect(launches.list([])).toMatchObject([{ state: 'spawning', log: ['resuming invoices again'] }])
  })

  it('tells a run that started before its process ended as started, not failed', async () => {
    const launches = createLaunches(clock('2026-11-17T10:00:00.000Z').now)
    const process = ended()
    launches.begin('l1', { command: 'run', feature: id.FEATURE }).booting(4242, process.promise)
    process.end(1)
    await process.promise

    const run = { id: 'run-1', feature: id.FEATURE, startedAt: '2026-11-17T10:00:01.000Z', pid: 4242 }
    expect(launches.list([run])).toMatchObject([{ state: 'started', run: 'run-1' }])
  })

  it('keeps a started launch a minute from the listing that found its run, however long its run took to show', () => {
    const time = clock('2026-11-17T10:05:00.000Z')
    const launches = createLaunches(time.now)
    launches.begin('l1', { command: 'run', feature: id.FEATURE }).booting(4242, ended().promise)
    const run = { id: 'run-1', feature: id.FEATURE, startedAt: '2026-11-17T10:00:00.000Z', pid: 4242 }

    expect(launches.list([run])).toMatchObject([{ state: 'started', at: { started: '2026-11-17T10:00:00.000Z' } }])
    time.pass(59_000)
    expect(launches.list([run])).toMatchObject([{ state: 'started' }])
    time.pass(2_000)
    expect(launches.list([run])).toEqual([])
  })

  it('forgets a started launch a minute after it found its run, and a failed one once dismissed or launched again', async () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    launches.begin('started', { command: 'run', feature: id.FEATURE }).booting(1, ended().promise)
    const process = ended()
    launches.begin('failed', { command: 'run', feature: OTHER_FEATURE }).booting(2, process.promise)
    process.end(1)
    await process.promise
    const run = { id: 'run-1', feature: id.FEATURE, startedAt: '2026-11-17T10:00:01.000Z', pid: 1 }

    expect(launches.list([run]).map(({ id, state }) => [id, state])).toEqual([
      ['started', 'started'],
      ['failed', 'failed'],
    ])
    time.pass(61_001)
    launches.dismiss('started')
    expect(launches.list([run]).map(({ id }) => id)).toEqual(['failed'])

    launches.begin('again', { command: 'run', feature: OTHER_FEATURE })
    expect(launches.list([run]).map(({ id }) => id)).toEqual(['again'])
  })

  it('forgets a failed launch once its feature is launched again by the tracker key it was asked by', async () => {
    const launches = createLaunches()
    const process = ended()
    const steps = launches.begin('failed', { command: 'run', feature: FeatureName.parse('DATA-12') })
    steps.spawning(FeatureName.parse('data-12'), progressLog())
    steps.booting(1, process.promise)
    process.end(1)
    await process.promise
    expect(launches.list([]).map(({ state }) => state)).toEqual(['failed'])

    launches.begin('again', { command: 'run', feature: FeatureName.parse('DATA-12') })

    expect(launches.list([]).map(({ id }) => id)).toEqual(['again'])
  })

  it('keeps a booting launch when the same feature is launched again, the lock refusing the second', () => {
    const launches = createLaunches()
    launches.begin('first', { command: 'run', feature: id.FEATURE }).booting(1, ended().promise)
    launches.begin('second', { command: 'run', feature: id.FEATURE }).forget()

    launches.dismiss('first')

    expect(launches.list([]).map(({ id, state }) => [id, state])).toEqual([['first', 'booting']])
  })
})

describe('a launch queued for a workspace slot', () => {
  it('lists it queued at its place, moves its place and keeps when it entered the queue', () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    const steps = launches.begin('l1', { command: 'run', feature: id.FEATURE })

    time.pass(2_000)
    steps.queued({ place: 2, of: 2 })
    time.pass(5_000)
    steps.queued({ place: 1, of: 1 })

    expect(launches.list([])).toEqual([
      {
        id: 'l1',
        command: 'run',
        feature: 'invoices',
        state: 'queued',
        place: { place: 1, of: 1 },
        at: { checking: '2026-11-17T10:00:00.000Z', queued: '2026-11-17T10:00:02.000Z' },
        log: [],
      },
    ])
  })

  it('lists a launch that left the queue as hosting, with no place and the time it entered the queue', () => {
    const time = clock('2026-11-17T10:00:00.000Z')
    const launches = createLaunches(time.now)
    const steps = launches.begin('l1', { command: 'run', feature: id.FEATURE })
    time.pass(2_000)
    steps.queued({ place: 1, of: 1 })
    time.pass(3_000)

    steps.unqueued()

    const [launch] = launches.list([])
    expect(launch).toMatchObject({
      state: 'hosting',
      at: {
        checking: '2026-11-17T10:00:00.000Z',
        queued: '2026-11-17T10:00:02.000Z',
        hosting: '2026-11-17T10:00:05.000Z',
      },
    })
    expect(launch?.place).toBeUndefined()
  })

  it('leaves a launch that never queued as it is when it is unqueued', () => {
    const launches = createLaunches()
    const steps = launches.begin('l1', { command: 'run', feature: id.FEATURE })
    steps.spawning(id.FEATURE, progressLog())

    steps.unqueued()

    expect(launches.list([]).map(({ state }) => state)).toEqual(['spawning'])
  })
})

describe('the launches whose process has not started', () => {
  const begun = () => {
    const launches = createLaunches()
    return { launches, steps: launches.begin('l1', { command: 'run', feature: id.FEATURE }) }
  }

  it('names a launch while it is checked, queued, then while its run host is prepared', () => {
    const { launches, steps } = begun()
    const checking = launches.notSpawned()
    steps.queued({ place: 1, of: 1 })
    const queued = launches.notSpawned()
    steps.unqueued()

    expect([checking, queued, launches.notSpawned()]).toEqual([['invoices'], ['invoices'], ['invoices']])
  })

  it('names no launch from the start of its process on', () => {
    const { launches, steps } = begun()
    steps.spawning(id.FEATURE, progressLog())
    const spawning = launches.notSpawned()
    steps.booting(1, new Promise(() => undefined))

    expect([spawning, launches.notSpawned()]).toEqual([[], []])
  })

  it('names no launch that was refused', () => {
    const { launches, steps } = begun()
    steps.forget()

    expect(launches.notSpawned()).toEqual([])
  })
})
