import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aLaunch } from '@bernard/testing/step'
import { beforeEach, describe, expect, it } from 'vitest'
import { spawnDetached } from '#cli/adapters/coder/host-release.ts'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { driver, IDENTITY } from '#cli-test/helpers/coder-runner.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fake-coder.ts'
import { SUPERVISORS } from '#cli-test/helpers/supervisors.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
})

const FEATURE = FeatureName.parse('demo')
const ORCHESTRATOR = 4242

function hostedRunner(hostName: string | undefined, pid = ORCHESTRATOR) {
  const events: RunnerEvent[] = []
  const said: string[] = []
  const waiters: Parameters<typeof spawnDetached>[0][] = []
  const runner = createCoderRunner(
    { template: 'bernard', repo: remoteOf(dir), supervisor: 'none' },
    {
      context: {
        naming: DEFAULT_BRANCH_NAMING,
        driver,
        launchOf: () => aLaunch(),
        telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
        features: 'docs/features',
        root: dir,
        scratch: 'tmp/factory',
        env: { ...coderEnv(dir), ...(hostName !== undefined && { CODER_WORKSPACE_NAME: hostName }) },
        secrets: createSecrets([]),
        pollMs: 50,
        onEvent: (event) => events.push(event),
        onFatal: () => {},
      },
      setup: { yes: true, env: {}, say: (line) => said.push(line) },
      supervisors: SUPERVISORS,
      host: { pid, spawn: (waiter) => waiters.push(waiter) },
    },
  )
  return { runner, events, said, waiters }
}

const deleted = () => {
  const file = join(dir, 'deleted')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
}

describe('the Coder runner releases the feature’s workspace', () => {
  beforeEach(() => {
    fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
  })

  it('at once when the run is not driven from it', async () => {
    const { runner, waiters } = hostedRunner(undefined)

    await runner.releaseFeature(FEATURE, { archived: true })

    expect(deleted()).toEqual(['demo-plan'])
    expect(waiters).toEqual([])
  })

  it('at once when the run is driven from another workspace', async () => {
    const { runner, waiters } = hostedRunner('demo-01')

    await runner.releaseFeature(FEATURE, { archived: true })

    expect(deleted()).toEqual(['demo-plan'])
    expect(waiters).toEqual([])
  })

  it('once the run has exited, when it is driven from it and archived', async () => {
    const { runner, events, said, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: true })

    expect(deleted()).toEqual([])
    expect(waiters).toEqual([
      {
        command: 'sh',
        args: ['-c', expect.stringContaining('coder delete "$2" --yes'), 'release', String(ORCHESTRATOR), 'demo-plan'],
        log: join(dir, 'tmp/factory/release-demo-plan.log'),
        env: expect.objectContaining({ CODER_WORKSPACE_NAME: 'demo-plan' }),
      },
    ])
    expect(events.filter((event) => !('workId' in event))).toEqual([])
    expect(said).toEqual(['workspace demo-plan is deleted once this run has exited'])
  })

  it('never, with the way to delete it, when it is driven from it and not archived', async () => {
    const { runner, events, waiters } = hostedRunner('demo-plan')

    await runner.releaseFeature(FEATURE, { archived: false })

    expect(deleted()).toEqual([])
    expect(waiters).toEqual([])
    expect(events.filter((event) => !('workId' in event))).toEqual([
      {
        type: 'warning',
        message:
          "workspace demo-plan is kept: it holds this run's trace. Delete it with `coder delete demo-plan --yes`",
      },
    ])
  })
})

describe('the detached waiter', () => {
  const afterGrace = 3000

  it('deletes the workspace only after the process it waits for has exited, and the grace', async () => {
    const orchestrator = spawn('sleep', ['1'], { stdio: 'ignore' })
    const exited = new Promise<number>((resolve) => {
      orchestrator.on('close', () => resolve(Date.now()))
    })
    const { runner, waiters } = hostedRunner('demo-plan', orchestrator.pid ?? 0)
    fakeWorkspace(dir, { name: 'demo-plan', branch: 'feat/demo' })
    await runner.releaseFeature(FEATURE, { archived: true })

    for (const waiter of waiters) {
      spawnDetached(waiter)
    }

    const closedAt = await exited
    expect(deleted()).toEqual([])
    const file = join(dir, 'deleted')
    while (!existsSync(file) && Date.now() < closedAt + afterGrace + 5_000) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    expect(deleted()).toEqual(['demo-plan'])
    expect(Date.now() - closedAt).toBeGreaterThanOrEqual(afterGrace - 100)
  }, 20_000)
})
