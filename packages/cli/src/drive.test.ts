import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { startFeature } from '@bernard/orchestrator/record/record'
import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type DriveSession, drive } from './drive.ts'
import type { Runner } from './runners/runner.ts'
import { tracked } from './runners/tracked.ts'

const unused = () => Promise.reject(new Error('not used here'))
const unusedRunner: Runner = {
  run: unused,
  rejoin: unused,
  prepare: unused,
  release: unused,
  park: unused,
  releaseFeature: async () => {},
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
    const inbox = join(mkdtempSync(join(tmpdir(), 'inbox-')), id.FEATURE)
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
