import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import type { Exec } from '#cli/processes/process.ts'
import { createSecrets } from '#cli/secrets.ts'
import { fakeSlots } from '#cli-test/helpers/fakes/workspace-slots.ts'
import type { GitWork, Place } from './git/git.ts'
import { gitTurns } from './git/turns.ts'
import { liveAttempts } from './live-attempts.ts'
import { none } from './none.ts'
import { readMachineUsage } from './step-run.ts'
import { supervisedAttempt } from './supervised-attempt.ts'

const driver: HarnessDriver = {
  command: () => [],
  model: () => undefined,
  effort: () => undefined,
  environment: () => ({}),
  answer: () => ({ outcome: { result: 'passed', decisions: [] }, handoff: {} }),
  readable: () => ({}),
}

function coderWork(answer: Exec): { work: GitWork; scripts: string[] } {
  const scripts: string[] = []
  const place: Place = {
    name: ({ ticket }) => (ticket === undefined ? 'invoices' : `invoices-${ticket}`),
    prepare: async () => {},
    shell: async (_owner, { script }) => {
      scripts.push(script)
      return answer
    },
    supervisor: async () => none,
    supervisors: { none, tmux },
    slots: fakeSlots(),
    ticketBranches: 'remote',
    runner: 'coder',
    release: async () => {},
    park: async () => {},
    releaseFeature: async () => {},
    parkFeature: async () => {},
    discard: async () => {},
  }
  const context = {
    naming: DEFAULT_BRANCH_NAMING,
    driver,
    launchOf: () => aLaunch(),
    telemetry: jsonlTelemetry(join(tmpdir(), 'step-run-test-runs')).start(aRunIdentity()),
    features: 'docs/features',
    root: '/tmp',
    scratch: 'tmp/factory',
    env: {},
    secrets: createSecrets([]),
    onEvent: () => {},
    onFatal: () => {},
  }
  const turns = gitTurns(place, { timeout: 60_000, emit: () => {} })
  return { work: { place, context, turns, timeoutProbe: 'true', live: liveAttempts() }, scripts }
}

const request = aStepRequest()

const attempt = supervisedAttempt(async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }), {
  scratch: 'tmp/factory',
  at: request,
  supervisor: none,
  supervisors: [none],
})

describe('the machine usage the runner reads once an attempt ended', () => {
  it('reads the meter’s files in the attempt’s step folder, and names the runner of its working copy', async () => {
    const { work, scripts } = coderWork({
      code: 0,
      stdout: 'pss-smaps\n52428800\n0m0.400s 0m0.100s\n',
      stderr: '',
      timedOut: false,
    })

    await expect(readMachineUsage(work, { request, attempt })).resolves.toEqual({
      cpuMs: 500,
      peakMemoryBytes: 52_428_800,
      machine: { runner: 'coder', platform: 'linux', method: 'pss-smaps' },
    })
    expect(scripts.at(-1)).toContain(`${attempt.folder}/usage.peak`)
  })

  it('gives no figure when the step folder cannot be read, and fails nothing', async () => {
    const { work } = coderWork({ code: 255, stdout: '', stderr: 'connection lost', timedOut: false })

    await expect(readMachineUsage(work, { request, attempt })).resolves.toEqual({})
  })
})
