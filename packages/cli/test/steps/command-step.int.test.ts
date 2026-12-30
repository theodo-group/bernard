import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import type { SupervisorKind } from '@bernard/contracts/config'
import { BranchName, StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { StepCrash } from '@bernard/orchestrator/ports'
import { stepImplementations } from '@bernard/orchestrator/step/implementations'
import type { CommandRequest } from '@bernard/orchestrator/step/step'
import { splitStamp } from '@bernard/telemetry/log-stamp'
import { aLinearUpstream } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it, vi } from 'vitest'
import { createActor, toPromise } from 'xstate'
import type { Supervisors } from '#cli/runners/supervisor.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { gone, killLeft, LONGER_THAN_A_TEST_MS, OUTLIVES_THE_TEST } from '#cli-test/helpers/machine/processes.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'
import {
  project as localProject,
  localRunner,
  worktree as worktreeOf,
} from '#cli-test/helpers/projects/local-project.ts'
import { written } from '#cli-test/helpers/runs/changes.ts'

const HANDOFF_DIR = 'docs/features/invoices/.pipeline/01/lint-1'

/** A local runner on a fresh project, and what it reported: the trace's events and each line of the attempt's log. */
async function project(supervisor: SupervisorKind = 'none', supervisors: Supervisors = SUPERVISORS) {
  const root = localProject()
  const { ready, events, telemetry, log: logged } = localRunner(root, { supervisor, supervisors })
  const appended = vi.spyOn(telemetry, 'append')
  const runner = await ready
  const worktree = worktreeOf(root, id.FIRST_TICKET)
  const log = (kind: 'attempt-log' | 'attempt-output') =>
    appended.mock.calls.filter(([stream]) => stream.kind === kind).map(([, line]) => line)
  const stamped = async () => {
    const start = events.find((event) => event.type === 'step.start')
    return start?.type === 'step.start' ? logged(start.attemptId) : []
  }
  return { runner, events, root, worktree, log, stamped }
}

const command = (
  source: { command: string } | { script: string },
  overrides: { timeout?: number; writeScope?: string[] } = {},
): CommandRequest => ({
  ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), { step: StepId.parse('lint'), attempt: 1 }),
  branch: BranchName.parse('ticket/invoices-01'),
  baseBranch: id.MAIN_BRANCH,
  handoffDir: HANDOFF_DIR,
  timeout: 30_000,
  ...source,
  ...overrides,
})

describe('a command step on the local runner', () => {
  it('passes on exit 0, with the contract’s variables and a handoff of `{}`', async () => {
    const { runner, worktree, events } = await project()

    const { outcome } = await runner.run(
      command({
        command: 'printf %s "$BERNARD_HANDOFF_DIR" > handoff-dir.txt && cp "$BERNARD_REQUEST" request-copy.json',
      }),
    )

    expect(outcome).toEqual({ result: 'passed', decisions: [] })
    expect(readFileSync(join(worktree, 'handoff-dir.txt'), 'utf8')).toBe(join(worktree, HANDOFF_DIR))
    expect(JSON.parse(readFileSync(join(worktree, 'request-copy.json'), 'utf8'))).toMatchObject({
      step: 'lint',
      command: expect.any(String),
    })
    expect(readFileSync(join(worktree, HANDOFF_DIR, 'handoff.json'), 'utf8')).toBe('{}\n')
    expect(existsSync(join(worktree, HANDOFF_DIR, 'request.json'))).toBe(false)
    const end = events.find((event) => event.type === 'step.end')
    expect(end).toMatchObject({ exitCode: 0, usage: { durationMs: expect.any(Number) } })
    expect(events.find((event) => event.type === 'step.start')).not.toHaveProperty('model')
  })

  it('runs a script by its shebang', async () => {
    const { runner, root, worktree } = await project()
    mkdirSync(join(root, '.factory/scripts'), { recursive: true })
    writeFileSync(
      join(root, '.factory/scripts/hello.sh'),
      '#!/bin/sh\nprintf \'{"handoff":{"seen":"%s"}}\' "$(basename "$BERNARD_REQUEST")" > "$BERNARD_HANDOFF_DIR/result.json"\n',
      { mode: 0o755 },
    )
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'hello')

    const { outcome } = await runner.run(command({ script: 'hello.sh' }))

    expect(outcome.result).toBe('passed')
    expect(JSON.parse(readFileSync(join(worktree, HANDOFF_DIR, 'handoff.json'), 'utf8'))).toEqual({
      seen: 'request.json',
    })
  })

  it('fails with the class `default` on exit 1', async () => {
    const { runner } = await project()

    const { outcome } = await runner.run(command({ command: 'exit 1' }))

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'default', error: 'the command exited with 1' })
  })

  it('blocks on exit 75', async () => {
    const { runner } = await project()

    const { outcome } = await runner.run(command({ command: 'exit 75' }))

    expect(outcome.result).toBe('blocked')
  })

  it('crashes on exit 127, reporting the exit code, with the duration of the attempt and no harness usage', async () => {
    const { runner, events } = await project()

    const crash = await runner.run(command({ command: 'no-such-program-here' })).catch((error: unknown) => error)

    expect(crash).toBeInstanceOf(StepCrash)
    expect(crash).toMatchObject({ message: expect.stringMatching(/exit 127/) })
    expect(crash).toHaveProperty('session.usage.durationMs', expect.any(Number))
    expect(crash).not.toHaveProperty('session.usage.inputTokens')
    expect(crash).not.toHaveProperty('session.usage.costUsd')

    expect(events.find((event) => event.type === 'step.end')).toMatchObject({ exitCode: 127 })
  })

  it('crashes on exit 126, a script without its executable bit, and reports the exit code', async () => {
    const { runner, events } = await project()

    await expect(runner.run(command({ command: "printf '' > x.sh; ./x.sh" }))).rejects.toThrow(/exit 126/)

    expect(events.find((event) => event.type === 'step.end')).toMatchObject({ exitCode: 126 })
  })

  it('crashes on a command that dies of a signal, and reports the exit code', async () => {
    const { runner, events } = await project()

    await expect(runner.run(command({ command: 'kill -SEGV $$' }))).rejects.toThrow(/exit 139/)

    expect(events.find((event) => event.type === 'step.end')).toMatchObject({ exitCode: 139 })
  })

  it('crashes when the step is blocked by a human, and stops the command', async ({ onTestFinished }) => {
    const { runner, root, worktree } = await project()
    onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))
    const controller = new AbortController()
    const running = runner.run(
      command({ command: `${OUTLIVES_THE_TEST} & echo $$ $! > shell.pid; wait` }, { timeout: LONGER_THAN_A_TEST_MS }),
      {
        signal: controller.signal,
      },
    )
    const [pid = 0, sleeping = 0] = (await written(join(worktree, 'shell.pid'))).split(' ').map(Number)
    onTestFinished(() => [pid, sleeping].forEach(killLeft))
    controller.abort()

    await expect(running).rejects.toThrow('the session was stopped')

    expect(() => process.kill(pid, 0)).toThrow()
    await gone(sleeping)
  })

  it('crashes on the timeout, and kills the command’s children', async ({ onTestFinished }) => {
    const { runner, worktree } = await project()

    await expect(
      runner.run(command({ command: `${OUTLIVES_THE_TEST} & echo $! > sleep.pid; wait` }, { timeout: 10_000 })),
    ).rejects.toThrow(/timed out/)

    const pid = Number(readFileSync(join(worktree, 'sleep.pid'), 'utf8'))
    onTestFinished(() => killLeft(pid))
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it('crashes on a command that ignores the TERM of the timeout, once the timeout kills it', async ({
    onTestFinished,
  }) => {
    const { runner, root, events } = await project()
    onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))

    await expect(
      runner.run(command({ command: "trap '' TERM; while :; do sleep 0.1; done" }, { timeout: 10_000 })),
    ).rejects.toThrow(/killed, by the timeout/)

    expect(events.find((event) => event.type === 'step.end')).toMatchObject({ exitCode: 137 })
  })

  it('takes the failure class, the handoff and the error from `result.json`, and leaves it out of the record', async () => {
    const { runner, worktree } = await project()

    const { outcome } = await runner.run(
      command({
        command: `echo '{"failureClass":"lint","error":"2 errors","handoff":{"errors":2}}' > "$BERNARD_HANDOFF_DIR/result.json"; exit 1`,
      }),
    )

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'lint', error: '2 errors' })
    expect(JSON.parse(readFileSync(join(worktree, HANDOFF_DIR, 'handoff.json'), 'utf8'))).toEqual({ errors: 2 })
    expect(existsSync(join(worktree, HANDOFF_DIR, 'result.json'))).toBe(false)
  })

  it('ignores a failure class on exit 0, with a warning', async () => {
    const { runner, events } = await project()

    const { outcome } = await runner.run(
      command({ command: `echo '{"failureClass":"lint"}' > "$BERNARD_HANDOFF_DIR/result.json"` }),
    )

    expect(outcome).toEqual({ result: 'passed', decisions: [] })
    expect(events.filter((event) => event.type === 'warning')).toEqual([
      { type: 'warning', message: 'lint: failureClass "lint" ignored, the command passed' },
    ])
  })

  it('crashes on a `result.json` that is malformed', async () => {
    const { runner, worktree } = await project()

    await expect(
      runner.run(command({ command: 'echo "{not json" > "$BERNARD_HANDOFF_DIR/result.json"' })),
    ).rejects.toThrow(/result.json is invalid/)
    expect(existsSync(join(worktree, HANDOFF_DIR, 'result.json'))).toBe(false)
  })

  it('crashes on a `result.json` with an unknown key', async () => {
    const { runner } = await project()

    await expect(
      runner.run(command({ command: `echo '{"summary":"x"}' > "$BERNARD_HANDOFF_DIR/result.json"` })),
    ).rejects.toThrow(/result.json is invalid/)
  })

  it('writes the lines of stdout and stderr to the attempt’s log', async () => {
    const { runner, log, stamped } = await project()

    await runner.run(command({ command: 'echo out; echo err >&2' }))

    expect(log('attempt-log').sort()).toEqual(['err', 'out'])
    expect((await stamped()).map(splitStamp).sort((a, b) => a.line.localeCompare(b.line))).toEqual([
      { at: expect.any(String), line: 'err' },
      { at: expect.any(String), line: 'out' },
    ])
    expect(log('attempt-output').sort()).toEqual(['err', 'out'])
  })

  it('restores what a command wrote outside its write scope, and fails with `out-of-scope-write`', async () => {
    const { runner, worktree } = await project()
    const pipeline = PipelineSchema.parse({
      scopes: { lint: { write: ['docs/**'] } },
      upstream: aLinearUpstream('plan'),
      downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
      delivery: {
        graphs: {
          ticket: {
            start: 'lint',
            steps: { lint: { command: 'true', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
          },
        },
      },
    })
    const { runStep, checkScope } = stepImplementations(pipeline, { runner }).actors
    const request = command(
      { command: 'mkdir -p docs; echo x > outside.txt; echo y > docs/inside.txt' },
      { writeScope: ['docs/**'] },
    )

    const { scopeCheck, ...session } = await toPromise(createActor(runStep, { input: request }).start())
    const outcome = await toPromise(
      createActor(checkScope, {
        input: { request, session: { outcome: session, checkpoint: scopeCheck?.checkpoint ?? '' } },
      }).start(),
    )

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'out-of-scope-write' })
    expect(existsSync(join(worktree, 'outside.txt'))).toBe(false)
    expect(existsSync(join(worktree, 'docs/inside.txt'))).toBe(true)
  })
})

const FAILS_LINT_WITH_RESULT = `echo x >> runs.txt; echo '{"failureClass":"lint","handoff":{"errors":2}}' > "$BERNARD_HANDOFF_DIR/result.json"; exit 1`

describe.concurrent.each(['none', 'tmux'] as const)('a command step under the supervisor %s', (supervisor) => {
  it('takes its outcome from `result.json`', async ({ onTestFinished }) => {
    const { runner, root, worktree } = await project(supervisor)
    onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))

    const { outcome } = await runner.run(command({ command: FAILS_LINT_WITH_RESULT }))

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'lint' })
    expect(JSON.parse(readFileSync(join(worktree, HANDOFF_DIR, 'handoff.json'), 'utf8'))).toEqual({ errors: 2 })
  })

  it('is read from its step folder, `result.json` included, once it ended while no run followed it', async ({
    onTestFinished,
  }) => {
    const { runner, root, worktree } = await project(supervisor)
    onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))
    await runner.run(command({ command: FAILS_LINT_WITH_RESULT }))
    rmSync(join(worktree, HANDOFF_DIR), { recursive: true })
    const resumed = localRunner(root)

    const { outcome } = await (await resumed.ready).rejoin(command({ command: FAILS_LINT_WITH_RESULT }))

    expect(outcome).toMatchObject({ result: 'failed', failureClass: 'lint' })
    expect(JSON.parse(readFileSync(join(worktree, HANDOFF_DIR, 'handoff.json'), 'utf8'))).toEqual({ errors: 2 })
    expect(readFileSync(join(worktree, 'runs.txt'), 'utf8')).toBe('x\n')
    expect(resumed.events.find((event) => event.type === 'step.start')).toMatchObject({ supervisor, rejoined: true })
  })

  it('crashes when the command ended without its exit code, and removes its step folder', async ({
    onTestFinished,
  }) => {
    const { runner, root, worktree } = await project(supervisor)
    onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))

    await expect(runner.run(command({ command: 'mkdir tmp/factory/steps/lint-1/exit.tmp' }))).rejects.toThrow(
      'the runner failed before the command reported its exit code',
    )
    expect(existsSync(join(worktree, 'tmp/factory/steps/lint-1'))).toBe(false)
  })
})
