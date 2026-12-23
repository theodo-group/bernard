import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { AttemptId, BranchName, FeatureName, HandoffName } from '@bernard/contracts/ids'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import { StepNotFoundError } from '@bernard/orchestrator/ports'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aLaunch } from '@bernard/testing/step'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import { exec } from '#cli/processes/process.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { supervisedAttempt } from '#cli/runners/supervised-attempt.ts'
import { createSecrets } from '#cli/secrets.ts'
import { coderEnv, fakeCoder, workspace as fakeWorkspace, remoteOf } from '#cli-test/helpers/fakes/coder.ts'
import { IDENTITY } from '#cli-test/helpers/fakes/coder-runner.ts'
import { driver, outcome } from '#cli-test/helpers/fakes/driver.ts'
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

describe('the Coder runner’s stopped sessions', () => {
  it('kills the session when the step is blocked, and ends the step', async () => {
    workspace('demo-01', 'ticket/demo-01')
    const pidFile = join(dir, 'session.pid')
    const hanging: HarnessDriver = {
      ...driver,
      command: () => ['sh', '-c', `echo $$ > ${pidFile}; exec sleep 60`],
      answer: () => {
        throw new Error('the session was stopped')
      },
    }
    const coder = createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver: hanging,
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
    const blocked = new AbortController()

    const running = coder.run(
      {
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
      },
      { signal: blocked.signal },
    )
    const pid = await vi.waitFor(
      () => {
        const written = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0
        expect(written).toBeGreaterThan(0)
        return written
      },
      { timeout: 10_000 },
    )
    blocked.abort()

    await expect(running).rejects.toThrow('the session was stopped')
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 })
  })
})

describe('the Coder runner’s supervisor', () => {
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
  const withoutTmux = () => writeFileSync(join(dir, 'no-tmux'), 'tmux() { return 127; }\n')
  const tmuxRunner = (events: RunnerEvent[], talking = driver) =>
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

  it('runs the steps of a workspace without tmux attached, warning once', async () => {
    workspace('demo-01', 'ticket/demo-01')
    withoutTmux()
    const events: RunnerEvent[] = []
    const coder = tmuxRunner(events, { ...driver, command: () => ['true'] })

    await coder.run(request)
    await coder.run({ ...request, ref: new AttemptRef(request.ref.actorId, { step: request.ref.step, attempt: 2 }) })

    expect(events.filter((event) => event.type === 'warning')).toEqual([
      {
        type: 'warning',
        message: expect.stringContaining('workspace demo-01 has no tmux: its steps run attached'),
      },
    ])
    expect(events.flatMap((event) => (event.type === 'step.start' ? [event.supervisor] : []))).toEqual(['none', 'none'])
  })

  it('does not find, with a warning, a step tmux ran in a workspace whose image lost it', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    await supervisedAttempt((script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: work }), {
      scratch: 'tmp/factory',
      ref: request.ref,
      supervisor: SUPERVISORS.tmux,
      supervisors: Object.values(SUPERVISORS),
    }).start({ exports: {}, command: 'sleep 30', merged: false })
    withoutTmux()
    const events: RunnerEvent[] = []

    await expect(tmuxRunner(events).rejoin(request)).rejects.toBeInstanceOf(StepNotFoundError)

    expect(events).toContainEqual({
      type: 'warning',
      message: expect.stringContaining('demo-01 has no tmux any more, which ran implement #1'),
    })
  })

  it('probes tmux again for the next step once a probe could not run', async () => {
    workspace('demo-01', 'ticket/demo-01')
    writeFileSync(
      join(dir, 'no-tmux'),
      'tmux() { if [ ! -e "$FAKE_CODER_DIR/probed" ]; then : > "$FAKE_CODER_DIR/probed"; exit 3; fi; command tmux "$@"; }\n',
    )
    const events: RunnerEvent[] = []
    const coder = tmuxRunner(events, { ...driver, command: () => ['true'] })

    await expect(coder.run(request)).rejects.toThrow('tmux cannot be looked for in demo-01')
    await coder.run({ ...request, ref: new AttemptRef(request.ref.actorId, { step: request.ref.step, attempt: 2 }) })

    expect(events.flatMap((event) => (event.type === 'step.start' ? [event.supervisor] : []))).toEqual(['tmux'])
  })

  it('goes on with a step whose start dropped its connection once tmux runs it', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    const telemetry = jsonlTelemetry(join(dir, 'runs'))
    const writer = telemetry.start(IDENTITY)
    const coder = createCoderRunner(
      { template: 'bernard', repo: remote(), supervisor: 'tmux' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver: { ...driver, command: () => ['bash', '-c', 'echo once >> runs; sleep 3; echo done'] },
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
    writeFileSync(join(dir, 'drop'), 'new-session -d')

    await expect(coder.run(request)).resolves.toMatchObject({ outcome })

    expect(existsSync(join(dir, 'drop'))).toBe(false)
    expect(readFileSync(join(work, 'runs'), 'utf8')).toBe('once\n')
    expect(
      await telemetry.read(writer.run, { kind: 'attempt-output', attempt: AttemptId.parse('demo-01/01-implement-1') }),
    ).toEqual(['done'])
  })

  it('rejoins a step whose step folder a dropped connection could not read at first', async () => {
    const work = workspace('demo-01', 'ticket/demo-01')
    await supervisedAttempt((script, options) => exec('bash', { args: ['-s'], ...options, stdin: script, cwd: work }), {
      scratch: 'tmp/factory',
      ref: request.ref,
      supervisor: SUPERVISORS.tmux,
      supervisors: Object.values(SUPERVISORS),
    }).start({ exports: {}, command: 'echo done', merged: false })
    await vi.waitFor(() => expect(existsSync(join(work, 'tmp/factory/steps/implement-1/exit'))).toBe(true), {
      timeout: 10_000,
    })
    writeFileSync(join(dir, 'drop'), 'echo open')
    const events: RunnerEvent[] = []

    await expect(tmuxRunner(events).rejoin(request)).resolves.toMatchObject({ outcome })

    expect(existsSync(join(dir, 'drop'))).toBe(false)
    expect(events).toContainEqual(expect.objectContaining({ type: 'step.start', supervisor: 'tmux', rejoined: true }))
  })
})
