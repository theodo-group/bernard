import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aLaunch } from '@bernard/testing/step'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { exec } from '#cli/processes/process.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { supervisedAttempt } from '#cli/runners/supervised-attempt.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { coderRunnerOf, IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver } from '#cli-test/helpers/fakes/driver.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
})
afterEach(() => {
  stopLeftAttemptsIn(join(dir, 'workspaces'), 'work')
})
const remote = () => remoteOf(dir)
const workspace = (name: string, branch?: string) => fakeWorkspace(dir, { name, branch })

const runner = () => coderRunnerOf(dir)

describe('the Coder runner’s step folders', () => {
  const request = {
    ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), {
      step: id.defaultStep('implement'),
      attempt: 1,
    }),
    branch: BranchName.parse('ticket/demo-01'),
    baseBranch: id.MAIN_BRANCH,
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
  }
  const coderRunner = (events: RunnerEvent[], talking = driver) =>
    createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'tmux' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver: talking,
          launchOf: () => aLaunch(),
          telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
          features: 'docs/features',
          root: dir,
          scratch: 'tmp/factory',
          env: coderEnv(dir),
          secrets: createSecrets([]),
          pollMs: 50,
          onEvent: (e) => events.push(e),
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )

  it('keeps a step’s step folder out of the changes it made, in a workspace that does not ignore it', async () => {
    workspace('demo-01', 'ticket/demo-01')
    const coder = coderRunner([], { ...driver, command: () => ['sh', '-c', 'mkdir -p src && echo x > src/a.ts'] })

    const checkpoint = await coder.workingCopy?.checkpoint(request)
    await coder.run(request)

    expect(await coder.workingCopy?.changedSince(request, { checkpoint: checkpoint ?? '' })).toEqual(['src/a.ts'])
  })

  it('cannot rejoin a step whose step folder no try could read', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    await supervisedAttempt((script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: work }), {
      scratch: 'tmp/factory',
      ref: request.ref,
      supervisor: SUPERVISORS.tmux,
      supervisors: Object.values(SUPERVISORS),
    }).start({ exports: {}, command: 'echo done', merged: false })
    writeFileSync(join(dir, 'refuse'), 'echo open')
    const events: RunnerEvent[] = []

    const rejoined = coderRunner(events).rejoin(request)

    await expect(rejoined).rejects.toThrow('the step folder of implement #1 cannot be read')
    await expect(rejoined).rejects.not.toBeInstanceOf(StepNotFoundError)
    expect(events.some((event) => event.type === 'step.start')).toBe(false)
  })

  it('does not find a step to rejoin in a workspace that is gone, and creates none', async () => {
    const events: RunnerEvent[] = []

    await expect(coderRunner(events).rejoin(request)).rejects.toThrow(
      new StepNotFoundError('demo-01 has no workspace to rejoin a step in'),
    )
    await expect(coderRunner([]).workingCopy?.checkpoint(request, { rejoin: true })).rejects.toBeInstanceOf(
      StepNotFoundError,
    )

    expect(events.filter((event) => !('workId' in event))).toEqual([])
    expect(existsSync(join(dir, 'workspaces', 'demo-01'))).toBe(false)
  })
})
describe('the Coder runner’s release', () => {
  const deleted = () => readFileSync(join(dir, 'deleted'), 'utf8').trim().split('\n')

  it('deletes a done ticket’s workspace, once though a resumed run releases it again', async () => {
    workspace('demo-01', 'ticket/demo-01')
    const coder = runner()

    await coder.release(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET))
    await coder.release(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET))

    expect(deleted()).toEqual(['demo-01'])
  })

  it('deletes the feature’s workspace once the feature is delivered', async () => {
    workspace('demo-plan', 'feat/demo')

    await runner().releaseFeature(FeatureName.parse('demo'), { archived: false })

    expect(deleted()).toEqual(['demo-plan'])
  })
})
