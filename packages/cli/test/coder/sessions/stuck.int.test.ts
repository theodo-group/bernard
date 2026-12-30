import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { AttemptId, BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aLaunch, aStepRequest } from '@bernard/testing/step'
import { waiting } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver, outcome } from '#cli-test/helpers/fakes/driver.ts'
import { alive, killLeft, OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'
import { seen } from '#cli-test/helpers/runs/changes.ts'

let dir: string

beforeEach(() => {
  dir = fakeCoder()
})
afterEach(() => {
  vi.useRealTimers()
  stopLeftAttemptsIn(join(dir, 'workspaces'), 'work')
})
const remote = () => remoteOf(dir)
const workspace = (name: string, branch?: string) => fakeWorkspace(dir, { name, branch })

describe('the Coder runner’s stuck sessions', () => {
  const request = aStepRequest({
    ref: new AttemptRef(ActorId.forTicket(FeatureName.parse('demo'), id.FIRST_TICKET), {
      step: id.defaultStep('implement'),
      attempt: 1,
    }),
    branch: BranchName.parse('ticket/demo-01'),
    handoff: HandoffName.parse('implement'),
  })
  const sessionRunner = (
    command: string[],
    talking: Partial<HarnessDriver> = {
      answer: () => {
        throw new Error('no answer')
      },
    },
  ) =>
    createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver: { ...driver, ...talking, command: () => command },
          launchOf: () => aLaunch(),
          telemetry: jsonlTelemetry(join(dir, 'runs')).start(IDENTITY),
          features: 'docs/features',
          root: dir,
          scratch: 'tmp/factory',
          env: coderEnv(dir),
          secrets: createSecrets([]),
          pollMs: 50,
          onEvent: () => {},
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )

  it('stops a session that writes nothing for its maxSilence, as a crash that names the silence', async ({
    onTestFinished,
  }) => {
    workspace('demo-01', 'ticket/demo-01')
    const marker = join(dir, 'workspaces', 'demo-01', 'session.test')

    await expect(
      sessionRunner(['bash', '-c', `echo $$ > ../session.test; ${OUTLIVES_THE_TEST}; true`]).run({
        ...request,
        maxSilence: 5_000,
      }),
    ).rejects.toThrow('the session wrote nothing for 5 s')

    const pid = Number(readFileSync(marker, 'utf8').trim())
    onTestFinished(() => killLeft(pid))
    expect(alive(pid)).toBe(false)
  })

  it('does not count a jump of the wall clock, such as a machine that slept, as silence', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    const followed = Promise.withResolvers<void>()
    const readable = () => {
      followed.resolve()
      return {}
    }
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })

    const session = 'echo started; while [ ! -e jumped ]; do sleep 0.1; done; sleep 1; true'
    const running = sessionRunner(['bash', '-c', session], { readable }).run({
      ...request,
      maxSilence: 5_000,
    })
    await waiting(
      () => 'the first line of the session',
      () => followed.promise,
    )
    vi.setSystemTime(Date.now() + 3_600_000)
    writeFileSync(join(work, 'jumped'), '')

    await expect(running).resolves.toMatchObject({ outcome })
  })

  it.each(['none', 'tmux'] as const)(
    'follows a step under %s through a dropped connection, which only delays a poll',
    async (supervisor) => {
      const work = workspace('demo-01', 'ticket/demo-01')
      const telemetry = jsonlTelemetry(join(dir, 'runs'))
      const writer = telemetry.start(IDENTITY)
      const coder = createCoderRunner(
        { template: 'bernard', repo: remote(), supervisor },
        {
          context: {
            naming: DEFAULT_BRANCH_NAMING,
            driver: {
              ...driver,
              command: () => ['bash', '-c', 'touch started; while [ ! -e dropped ]; do sleep 0.1; done; echo done'],
            },
            launchOf: () => aLaunch(),
            telemetry: writer,
            features: 'docs/features',
            root: dir,
            scratch: 'tmp/factory',
            env: coderEnv(dir),
            secrets: createSecrets([]),
            pollMs: 50,
            onEvent: () => {},
            onFatal: () => {},
          },
          setup: { yes: true, env: {}, say: () => {} },
          supervisors: SUPERVISORS,
        },
      )

      const running = coder.run(request)
      await seen(work, () => existsSync(join(work, 'started')))
      writeFileSync(join(dir, 'drop'), '')
      await seen(dir, () => !existsSync(join(dir, 'drop')))
      writeFileSync(join(work, 'dropped'), '')

      await expect(running).resolves.toMatchObject({ outcome })
      expect(existsSync(join(dir, 'drop'))).toBe(false)
      expect(
        await telemetry.read(writer.run, {
          kind: 'attempt-output',
          attempt: AttemptId.parse('demo-01/01-implement-1'),
        }),
      ).toEqual(['done'])
    },
  )

  it('stops the session an earlier attempt left running before it starts the next one', async ({ onTestFinished }) => {
    const work = workspace('demo-01', 'ticket/demo-01')
    const server = 'bernard-$(pwd -P | cksum | cut -d" " -f1)'
    onTestFinished(() => {
      execFileSync('bash', ['-c', `tmux -L "${server}" kill-server 2>/dev/null || true`], { cwd: work })
    })
    execFileSync(
      'bash',
      ['-c', `tmux -L "${server}" -f /dev/null new-session -d -s step-implement-1 '${OUTLIVES_THE_TEST}'`],
      {
        cwd: work,
      },
    )

    await expect(
      sessionRunner(['true']).run({
        ...request,
        ref: new AttemptRef(request.ref.actorId, { step: request.ref.step, attempt: 2 }),
      }),
    ).rejects.toThrow('no answer')

    const left = execFileSync(
      'bash',
      ['-c', `tmux -L "${server}" has-session -t =step-implement-1 2>/dev/null && echo alive || echo stopped`],
      {
        cwd: work,
        encoding: 'utf8',
      },
    )
    expect(left.trim()).toBe('stopped')
  })
})
