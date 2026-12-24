import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aLaunch } from '@bernard/testing/step'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver } from '#cli-test/helpers/fakes/driver.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
  fakeWorkspace(dir, { name: 'demo-01', branch: 'ticket/demo-01' })
  writeFileSync(join(dir, 'outdated-demo-01'), '')
})
afterEach(() => {
  stopLeftAttemptsIn(join(dir, 'workspaces'), 'work')
})

const updated = () => (existsSync(join(dir, 'updated')) ? readFileSync(join(dir, 'updated'), 'utf8') : '')

const runnerOn = ({ local }: { local: boolean }, events: RunnerEvent[]) =>
  createCoderRunner(
    { template: 'bernard', repo: remoteOf(dir), local, supervisor: 'none' },
    {
      context: {
        naming: DEFAULT_BRANCH_NAMING,
        driver: { ...driver, command: () => ['true'] },
        launchOf: () => aLaunch(),
        telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
        features: 'docs/features',
        root: dir,
        scratch: 'tmp/factory',
        env: coderEnv(dir),
        secrets: createSecrets([]),
        pollMs: 50,
        onEvent: (event) => events.push(event),
        onFatal: () => {},
      },
      setup: { yes: true, env: {}, say: () => {} },
      supervisors: SUPERVISORS,
    },
  )

const step = (attempt: number) => ({
  ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), {
    step: id.defaultStep('implement'),
    attempt,
  }),
  branch: BranchName.parse('ticket/demo-01'),
  baseBranch: id.MAIN_BRANCH,
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse('implement'),
  maxSilence: 60_000,
})

describe('an outdated workspace', () => {
  it('is updated on the local Coder before a step runs in it, once per run', async () => {
    const events: RunnerEvent[] = []
    const runner = runnerOn({ local: true }, events)

    await runner.run(step(1))
    writeFileSync(join(dir, 'outdated-demo-01'), '')
    await runner.run(step(2))

    expect(updated()).toBe('demo-01\n')
    expect(events).toContainEqual({ type: 'environment', where: 'demo-01', action: 'update' })
  })

  it('is left as it is on a shared Coder', async () => {
    await runnerOn({ local: false }, []).run(step(1))

    expect(updated()).toBe('')
  })

  it('is left as it is when the local Coder only packs the files of an attempt', async () => {
    const runner = runnerOn({ local: true }, [])

    await runner.packFiles(
      ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET),
      'docs/features/demo/.pipeline/01/implement-1',
    )

    expect(updated()).toBe('')
  })
})
