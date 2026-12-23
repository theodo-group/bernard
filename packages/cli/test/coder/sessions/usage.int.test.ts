import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { idleRunner, StepCrash } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import { launch } from '@bernard/orchestrator/record/record'
import { runStep } from '@bernard/orchestrator/session/live-step'
import type { StepRun } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { aPipeline } from '@bernard/testing/feature'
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
})
afterEach(() => {
  stopLeftAttemptsIn(join(dir, 'workspaces'), 'work')
})
const remote = () => remoteOf(dir)
const workspace = (name: string, branch?: string) => fakeWorkspace(dir, { name, branch })

describe('the Coder runner’s usage', () => {
  const ending = async (talking: HarnessDriver, settled: (run: Promise<StepRun>) => Promise<unknown>) => {
    workspace('demo-01', 'ticket/demo-01')
    const events: RunnerEvent[] = []
    const coder = createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'none' },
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
    await settled(coder.run(request))
    const end = events.find((e) => e.type === 'step.end')
    return end?.type === 'step.end' ? end : undefined
  }
  const printing: HarnessDriver = {
    ...driver,
    command: () => ['sh', '-c', String.raw`sleep 0.2; printf '{"n":1}\n'`],
  }
  const succeeding = (run: Promise<unknown>) => run
  const crashing = (run: Promise<unknown>) => expect(run).rejects.toThrow('no answer')

  it('carries the duration with what the driver read, on step.end', async () => {
    const end = await ending(
      { ...printing, readable: () => ({ usage: { outputTokens: 7, costUsd: 0.1 } }) },
      succeeding,
    )
    expect(end).toMatchObject({ usage: { outputTokens: 7, costUsd: 0.1 } })
    expect(end?.error).toBeUndefined()
    expect(end?.usage?.durationMs).toBeGreaterThanOrEqual(200)
  })

  it('carries no tokens, cost or AI credits when the driver read nothing, not zeros', async () => {
    const end = await ending(printing, succeeding)
    expect(end?.usage).not.toHaveProperty('inputTokens')
    expect(end?.usage).not.toHaveProperty('outputTokens')
    expect(end?.usage).not.toHaveProperty('costUsd')
    expect(end?.usage).not.toHaveProperty('aiCredits')
  })

  it.runIf(process.platform === 'linux')(
    'carries the machine usage measured in the workspace, on step.end, in the session it returns and in the record line made of it',
    async () => {
      let ran: StepRun | undefined
      const end = await ending(
        {
          ...driver,
          command: () => ['sh', '-c', String.raw`sleep 2.5; printf '{"n":1}\n'`],
        },
        async (run) => {
          ran = await run
        },
      )
      expect(end?.usage).toEqual(ran?.session?.usage)
      const lines: RecordLine[] = []
      const featureRun = launch(
        {
          feature: FeatureName.parse('demo'),
          naming: DEFAULT_BRANCH_NAMING,
          runner: idleRunner,
          append: async (_ref, line) => {
            lines.push(line)
          },
        },
        { start: { name: 'bugfix', pipeline: aPipeline() }, records: undefined },
      )
      const stepRun = ran
      if (stepRun === undefined) {
        throw new Error('the step did not settle')
      }
      await runStep(featureRun, {
        ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), {
          step: id.defaultStep('implement'),
          attempt: 1,
        }),
        work: async () => stepRun,
        signal: undefined,
      })
      expect(lines).toHaveLength(1)
      expect(lines[0]).toMatchObject({ kind: 'result', usage: end?.usage })
      expect(end?.usage).toMatchObject({
        cpuMs: expect.any(Number),
        peakMemoryBytes: expect.any(Number),
        machine: { runner: 'coder', platform: 'linux', method: 'pss-smaps' },
      })
    },
  )

  it('carries the usage of a session that crashed', async () => {
    const end = await ending(
      {
        ...printing,
        readable: () => ({ usage: { costUsd: 0.2 } }),
        answer: () => {
          throw new Error('no answer')
        },
      },
      async (run) => {
        await crashing(run)
        await expect(run).rejects.toBeInstanceOf(StepCrash)
        await expect(run).rejects.toMatchObject({ session: { usage: { costUsd: 0.2 } } })
      },
    )
    expect(end).toMatchObject({ error: expect.stringContaining('no answer'), usage: { costUsd: 0.2 } })
    expect(end?.usage?.durationMs).toBeGreaterThanOrEqual(200)
  })
})
