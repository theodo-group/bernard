import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { TicketId } from '@bernard/contracts/ids'
import { startFeature } from '@bernard/orchestrator/record/record'
import { fakeRecords, fakeRunner, pendingRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { untilInMemory } from '@bernard/testing/waits'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Runner } from '#cli/runners/runner.ts'
import { tracked } from '#cli/runners/tracked.ts'
import { type DriveSession, drive } from './drive.ts'

const unused = () => Promise.reject(new Error('not used here'))
const unusedRunner: Runner = {
  run: unused,
  rejoin: unused,
  prepare: unused,
  release: unused,
  park: unused,
  releaseFeature: async () => {},
  parkFeature: async () => {},
  packFiles: unused,
  placeFile: unused,
  publishDocuments: unused,
  readyWorkingCopy: unused,
  stopAttached: unused,
  readTicketFile: unused,
  discard: unused,
  restartFeature: unused,
  featureSlug: unused,
}

describe('the end of a run', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('drops the answers left in the inbox, saying each, and closes the inbox', async () => {
    const { runner } = fakeRunner({ tickets: [{ tickets: [{ id: id.FIRST_TICKET, dependsOn: [] }] }] })
    const featureRun = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: aLinearUpstream('plan') }),
      runner,
      append: fakeRecords().append,
    })
    const inbox = join(tempFolder('inbox-'), id.FEATURE)
    mkdirSync(inbox)
    writeFileSync(join(inbox, '1765000000100-aaaa.json'), '{}')
    const said: string[] = []
    // A session is the run's whole wiring: this one holds the parts the end of a run touches, and a fatal error stops
    // the run at its first tick, before it takes any answer.
    const session: DriveSession = {
      runner: tracked(unusedRunner),
      tracker: undefined,
      records: { settled: async () => {}, close: async () => {} },
      telemetry: { machines: () => {} },
      fatal: () => new Error('the run stops'),
      say: (line) => said.push(line),
      trace: () => {},
      warn: () => {},
      archive: async () => false,
    }
    const options = { feature: id.FEATURE, resumeFlags: [], upstreamDone: false }

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const driven = expect(drive(featureRun, { session, options, inbox })).rejects.toThrow('the run stops')
    await vi.advanceTimersByTimeAsync(1000)
    await driven

    expect(said).toContain(
      'answer 1765000000100-aaaa dropped: the run ended before it took it, `bernard resume` sends it again',
    )
    expect(readdirSync(inbox)).toEqual(['closed'])
  })
})

describe('a run whose every ticket waits on a human', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('goes on while a step runs, then stalls at the second tick: the first one parks the ticket', async () => {
    const { runner, started, pass } = pendingRunner()
    const parked: string[] = []
    const followed = tracked({
      ...unusedRunner,
      run: runner.run,
      publishDocuments: async () => {},
      readTicketFile: async () => undefined,
      park: async (_feature, ticket) => {
        parked.push(String(ticket))
      },
    })
    const gated = {
      start: 'build',
      steps: {
        build: { prompt: 'build', onPass: 'review' },
        review: { gate: true, onPass: 'report' },
        report: { prompt: 'report', onPass: 'DONE' },
      },
    }
    const featureRun = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: aLinearUpstream('plan'), delivery: { graphs: { ticket: gated } } }),
      runner: followed,
      append: fakeRecords().append,
    })
    const inbox = join(tempFolder('inbox-'), id.FEATURE)
    mkdirSync(inbox)
    let end: string[] | undefined
    const session: DriveSession = {
      runner: followed,
      tracker: undefined,
      records: { settled: async () => {}, close: async () => {} },
      telemetry: { machines: () => {} },
      fatal: () => undefined,
      say: () => {},
      trace: (event) => {
        if (event.type === 'run.end') {
          end = event.waiting
        }
      },
      warn: () => {},
      archive: async () => true,
    }
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const driven = drive(featureRun, {
      session,
      options: { feature: id.FEATURE, resumeFlags: [], upstreamDone: false },
      inbox,
    })
    await untilInMemory(() => started('plan') === 1)
    pass('plan')
    await untilInMemory(() => started('tickets') === 1)
    pass('tickets', { tickets: [ONE_TICKET] })
    await untilInMemory(() => started('build') === 1)

    await vi.advanceTimersByTimeAsync(60_000)
    expect({ parked, end }).toEqual({ parked: [], end: undefined })

    pass('build')
    await untilInMemory(() => !followed.busy())
    await vi.advanceTimersByTimeAsync(1000)
    expect({ parked, end }).toEqual({ parked: ['01'], end: undefined })
    await vi.advanceTimersByTimeAsync(1000)
    expect(end).toContain('ticket 01  waiting on a human at review')
    expect((await driven).status).toBe('stalled')
  })
})

const UNGATED = {
  start: 'build',
  steps: { build: { prompt: 'build', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
}

const ONE_TICKET = { id: id.FIRST_TICKET, dependsOn: [] }

describe('the working copies of the feature at the end of a run', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  async function ended({
    tickets,
    fatal,
    parkFails = false,
    unpushed,
  }: {
    tickets: { id: TicketId; dependsOn: TicketId[] }[]
    fatal?: Error
    parkFails?: boolean
    unpushed?: Error
  }) {
    const { runner } = fakeRunner({ tickets: [{ tickets }] })
    const featureRun = await startFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      name: 'bugfix',
      pipeline: aPipeline({ upstream: aLinearUpstream('plan'), delivery: { graphs: { ticket: UNGATED } } }),
      runner,
      append: fakeRecords().append,
    })
    const inbox = join(tempFolder('inbox-'), id.FEATURE)
    mkdirSync(inbox)
    const order: string[] = []
    const said: string[] = []
    const session: DriveSession = {
      runner: tracked({
        ...unusedRunner,
        publishDocuments: async () => {},
        release: async () => {},
        readTicketFile: async () => undefined,
        releaseFeature: async (feature, { archived, pushed }) => {
          order.push(`release ${feature}, archived: ${archived}, pushed: ${pushed}`)
        },
        parkFeature: async (feature, { archived }) => {
          order.push(`park ${feature}, archived: ${archived}`)
          if (parkFails) {
            throw new Error('coder stop failed')
          }
        },
      }),
      tracker: undefined,
      records: {
        settled: async () => {
          if (unpushed !== undefined) {
            throw unpushed
          }
        },
        close: async () => {},
      },
      telemetry: { machines: () => {} },
      fatal: () => fatal,
      say: (line) => {
        said.push(line)
      },
      trace: (event) => {
        if (event.type === 'run.end') {
          order.push(`run.end ${event.status}`)
        }
      },
      warn: () => {},
      archive: async () => {
        order.push('archive')
        return true
      },
    }
    const options = { feature: id.FEATURE, resumeFlags: [], upstreamDone: false }
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const driven = drive(featureRun, { session, options, inbox }).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(5000)
    await driven
    return { order, said }
  }

  it('parks them once the run that stalled has written its end and archived it, and releases nothing', async () => {
    expect((await ended({ tickets: [] })).order).toEqual([
      'run.end stalled',
      'archive',
      `park ${id.FEATURE}, archived: true`,
    ])
  })

  it('parks them once the run that a fatal error stopped has written its end and archived it', async () => {
    expect((await ended({ tickets: [ONE_TICKET], fatal: new Error('the run stops') })).order).toEqual([
      'run.end stalled',
      'archive',
      `park ${id.FEATURE}, archived: true`,
    ])
  })

  it('releases them once the delivered run has written its end and archived it, and parks nothing', async () => {
    expect((await ended({ tickets: [ONE_TICKET] })).order).toEqual([
      'run.end done',
      'archive',
      `release ${id.FEATURE}, archived: true, pushed: true`,
    ])
  })

  it('tells the release of the delivered run that a record was not pushed, saying why', async () => {
    const unpushed = new Error('a record was committed but not pushed: invoices: rejected')

    const { order, said } = await ended({ tickets: [ONE_TICKET], unpushed })

    expect(order).toEqual(['run.end done', 'archive', `release ${id.FEATURE}, archived: true, pushed: false`])
    expect(said).toContain('Error: a record was committed but not pushed: invoices: rejected')
  })

  it('settles the run that stalled, saying so, when the stop of the working copies fails', async () => {
    const { order, said } = await ended({ tickets: [], parkFails: true })

    expect(order).toEqual(['run.end stalled', 'archive', `park ${id.FEATURE}, archived: true`])
    expect(said).toContain("stop of the feature's working copies failed: Error: coder stop failed")
  })
})
