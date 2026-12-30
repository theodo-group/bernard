import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActorId } from '@bernard/contracts/actor-id'
import type { SupervisorKind } from '@bernard/contracts/config'
import { HandoffName, StepId } from '@bernard/contracts/ids'
import { type HarnessDriver, StepCrash, StepNotFoundError } from '@bernard/orchestrator/ports'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it, type TestContext, vi } from 'vitest'
import { exec } from '#cli/processes/process.ts'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import { none } from '#cli/runners/none.ts'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { quote, type Shell } from '#cli/runners/shell.ts'
import { supervisedAttempt } from '#cli/runners/supervised-attempt.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import {
  alive,
  gone,
  killLeft,
  killLeftGroup,
  LONGER_THAN_A_TEST_MS,
  OUTLIVES_THE_TEST,
} from '#cli-test/helpers/machine/processes.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { stopLeftAttemptsIn } from '#cli-test/helpers/machine/tmux.ts'
import { driver, localRunner, project, step, worktree } from '#cli-test/helpers/projects/local-project.ts'
import { seen, written } from '#cli-test/helpers/runs/changes.ts'

const ANSWER = '{"outcome":{"result":"passed","decisions":[]},"handoff":{"summary":"done"}}'

function sessionsProject(onTestFinished: TestContext['onTestFinished']): string {
  const root = project()
  onTestFinished(() => stopLeftAttemptsIn(join(root, 'tmp/factory/worktrees')))
  return root
}

const TMUX_SERVER = `tmux -L "bernard-$(pwd -P | cksum | cut -d' ' -f1)"`

const killingTmux = (root: string, onTestFinished: TestContext['onTestFinished']) =>
  onTestFinished(() => {
    inWorktree(root, `${TMUX_SERVER} kill-server 2>/dev/null || true`)
  })

const killingGroup = (leader: ChildProcess, onTestFinished: TestContext['onTestFinished']) =>
  onTestFinished(() => killLeftGroup(Number(leader.pid)))

const IMPLEMENT_1 = { name: 'implement-1', script: 'tmp/factory/steps/implement-1/launch.sh' }

const inWorktree = (root: string, script: string) =>
  execFileSync('bash', ['-c', script], { cwd: worktree(root, id.FIRST_TICKET), encoding: 'utf8' })

const runs = (root: string, supervisor: SupervisorKind) =>
  inWorktree(
    root,
    `if { ${SUPERVISORS[supervisor].running(IMPLEMENT_1)}\n}; then echo yes; else echo no; fi`,
  ).trim() === 'yes'

const shellIn =
  (where: string): Shell =>
  (script, options) =>
    exec('bash', { args: ['-s'], ...options, stdin: script, cwd: where })

const tmuxGone = { ...SUPERVISORS, tmux: { ...SUPERVISORS.tmux, probe: 'false' } }

const startOf = (events: RunnerEvent[]) => events.filter((event) => event.type === 'step.start')

const session = (script: string, answer?: HarnessDriver['answer']): HarnessDriver => ({
  ...driver,
  command: () => ['sh', '-c', script],
  ...(answer !== undefined && { answer }),
})

const stepFolder = (root: string, name = 'implement-1') =>
  join(worktree(root, id.FIRST_TICKET), 'tmp/factory/steps', name)

const RECORDS_ITS_PID = `echo $$ > step.pid; exec ${OUTLIVES_THE_TEST}`

const recordedPid = async (
  root: string,
  { onTestFinished, file = 'step.pid' }: Pick<TestContext, 'onTestFinished'> & { file?: string },
) => {
  const pid = Number(await written(join(worktree(root, id.FIRST_TICKET), file)))
  onTestFinished(() => killLeft(pid))
  return pid
}

const gitDir = (root: string) => inWorktree(root, 'git rev-parse --absolute-git-dir').trim()

describe.concurrent('a step the local runner runs', () => {
  it('reports the model the driver resolved on the step’s start and end, and none for the session’s default', async () => {
    const root = project()
    const { ready, events } = localRunner(root, {
      session: { ...driver, model: (request) => (request.tier ? 'opus' : undefined) },
    })
    const runner = await ready

    await runner.run(step({ tier: 'deep' }))
    await runner.run(
      step({
        ref: anAttemptRef({ step: StepId.parse('validate') }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('validate'),
      }),
    )

    const starts = events.filter((event) => event.type === 'step.start')
    const ends = events.filter((event) => event.type === 'step.end')
    expect(starts[0]).toMatchObject({ model: 'opus' })
    expect(ends[0]).toMatchObject({ model: 'opus' })
    expect(starts[1]).not.toHaveProperty('model', expect.anything())
    expect(ends[1]).not.toHaveProperty('model', expect.anything())
  })

  it('fails the step when the session does not answer, with its exit code and error output', async () => {
    const root = project()
    const silent: HarnessDriver = {
      ...driver,
      model: () => 'opus',
      command: () => ['sh', '-c', 'echo "rate limited" >&2; exit 7'],
      answer: () => {
        throw new Error('no outcome')
      },
    }
    const { ready, events } = localRunner(root, { session: silent })
    const runner = await ready

    await expect(runner.run(step())).rejects.toThrow('no outcome (exit 7) rate limited')
    expect(events.at(-1)).toMatchObject({ type: 'step.end', error: 'no outcome (exit 7) rate limited', model: 'opus' })
  })

  it('kills the session when the step is blocked, and ends the step', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const hanging: HarnessDriver = {
      ...driver,
      command: () => ['sh', '-c', `echo $$ > session.pid; exec ${OUTLIVES_THE_TEST}`],
      answer: () => {
        throw new Error('the session was stopped')
      },
    }
    const runner = await localRunner(root, { session: hanging }).ready
    const blocked = new AbortController()

    const running = runner.run(step(), { signal: blocked.signal })
    const pid = await recordedPid(root, { onTestFinished, file: 'session.pid' })
    blocked.abort()

    await expect(running).rejects.toThrow('the session was stopped')
    await gone(pid)
  })

  it('ends a step that was blocked before it started, without waiting for its session', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const command = vi.fn(() => ['sh', '-c', `exec ${OUTLIVES_THE_TEST}`])
    const hanging: HarnessDriver = {
      ...driver,
      command,
      answer: () => {
        throw new Error('the session was stopped')
      },
    }
    const runner = await localRunner(root, { session: hanging }).ready
    const blocked = new AbortController()
    blocked.abort()

    const running = runner.run(step({ maxSilence: LONGER_THAN_A_TEST_MS }), { signal: blocked.signal })

    await expect(running).rejects.toThrow('the session was stopped')
    expect(command).not.toHaveBeenCalled()
  })

  it('fails the step when its handoff cannot be written', async () => {
    const root = project()
    const { ready, events } = localRunner(root, { session: { ...driver, model: () => 'opus' } })
    const runner = await ready

    // README.md is a file: no directory can be made under it.
    const running = runner.run(step({ handoffDir: 'README.md/implement-1' }))
    await expect(running).rejects.toThrow(/writing the handoff failed/)
    await expect(running).rejects.toBeInstanceOf(StepCrash)
    await expect(running).rejects.toMatchObject({
      session: { model: 'opus', usage: { durationMs: expect.any(Number) } },
    })
    expect(events.at(-1)).toMatchObject({
      type: 'step.end',
      error: expect.stringMatching(/writing the handoff failed/),
      model: 'opus',
    })
    expect(events.at(-1)).not.toHaveProperty('outcome')
  })

  it('checkpoints the working copy, untracked files included, and restores only what the step changed', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const request = step()
    const where = worktree(root, id.FIRST_TICKET)
    await runner.run(request)
    // The uncommitted work of the steps before: a modified file, and an untracked one.
    writeFileSync(join(where, 'README.md'), 'earlier\n')
    writeFileSync(join(where, 'earlier.txt'), 'earlier\n')
    const checkpoint = await runner.workingCopy?.checkpoint(request)
    writeFileSync(join(where, 'README.md'), 'changed\n')
    writeFileSync(join(where, 'earlier.txt'), 'changed\n')
    writeFileSync(join(where, 'new.txt'), 'new\n')
    rmSync(join(where, '.gitignore'))

    const changed = await runner.workingCopy?.changedSince(request, { checkpoint: checkpoint ?? '' })
    await runner.workingCopy?.restore(request, { checkpoint: checkpoint ?? '', paths: changed ?? [] })

    expect(changed).toEqual(['.gitignore', 'README.md', 'earlier.txt', 'new.txt'])
    expect(readFileSync(join(where, 'README.md'), 'utf8')).toBe('earlier\n')
    expect(readFileSync(join(where, 'earlier.txt'), 'utf8')).toBe('earlier\n')
    expect(readFileSync(join(where, '.gitignore'), 'utf8')).toBe('tmp/\n')
    expect(existsSync(join(where, 'new.txt'))).toBe(false)
  })

  it.each([
    {
      title: 'answers true for a checkpoint commit the working copy holds',
      name: (checkpoint: string) => checkpoint,
      expected: true,
    },
    { title: 'answers false for a sha the working copy does not hold', name: () => '1'.repeat(40), expected: false },
  ])('$title', async ({ name, expected }) => {
    const root = project()
    const runner = await localRunner(root).ready
    const request = step()
    await runner.run(request)
    const checkpoint = (await runner.workingCopy?.checkpoint(request)) ?? ''

    await expect(runner.workingCopy?.holdsCheckpoint(request, name(checkpoint))).resolves.toBe(expected)
  })

  it('refuses a name that is no sha', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const request = step()
    await runner.run(request)

    await expect(runner.workingCopy?.holdsCheckpoint(request, 'not a sha')).rejects.toThrow('failed: fatal')
  })

  it('runs a git script of more than 128 KiB', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const request = step()
    // WARNING: one long value, not many paths: a restore starts processes for each path, and thousands of them outlast the timeout.
    const given = 'x'.repeat(1024 * 1024)

    await runner.workingCopy?.checkpoint(request, { given })

    await expect(runner.workingCopy?.checkpoint(request, { rejoin: true })).resolves.toBe(given)
  })

  it('refuses a sha the working copy holds that is no commit', async () => {
    const root = project()
    const runner = await localRunner(root).ready
    const request = step()
    await runner.run(request)
    const checkpoint = (await runner.workingCopy?.checkpoint(request)) ?? ''
    const tree = execFileSync('git', ['rev-parse', `${checkpoint}^{tree}`], {
      cwd: worktree(root, id.FIRST_TICKET),
      encoding: 'utf8',
    }).trim()

    await expect(runner.workingCopy?.holdsCheckpoint(request, tree)).rejects.toThrow('failed:')
  })

  it('writes the handoff to the step’s handoff directory', async () => {
    const root = project()
    const runner = await localRunner(root).ready

    await runner.run(step({ handoffDir: 'docs/features/invoices/.pipeline/01/implement-1' }))

    const handoff = join(
      worktree(root, id.FIRST_TICKET),
      'docs/features/invoices/.pipeline/01/implement-1/handoff.json',
    )
    expect(JSON.parse(readFileSync(handoff, 'utf8'))).toEqual({ summary: 'done' })
  })
})

describe.concurrent.each(['none', 'tmux'] as const)('a step run under the supervisor %s', (supervisor) => {
  it('writes its stream to its step folder, which names its supervisor, and each of its lines to the session log', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    const { ready, events, output } = localRunner(root, { supervisor })
    const runner = await ready

    await runner.run(step())

    expect(readFileSync(join(stepFolder(root), 'stream.jsonl'), 'utf8').trim()).toBe(ANSWER)
    expect(readFileSync(join(stepFolder(root), 'exit'), 'utf8').trim()).toBe('0')
    expect(readFileSync(join(stepFolder(root), 'supervisor'), 'utf8').trim()).toBe(supervisor)
    expect(existsSync(join(stepFolder(root), 'env'))).toBe(false)
    const [start] = startOf(events)
    expect(start).toMatchObject({ supervisor })
    expect(start).not.toHaveProperty('rejoined')
    expect(start === undefined ? [] : await output(start.attemptId)).toEqual([ANSWER])
  })

  it('crashes a step whose process was stopped before it answered', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const killed = session(`echo started; ${RECORDS_ITS_PID}`, () => {
      throw new Error('no outcome')
    })
    const runner = await localRunner(root, { session: killed, supervisor }).ready

    const running = runner.run(step())
    const pid = await recordedPid(root, { onTestFinished })
    await seen(gitDir(root), () => runs(root, supervisor))
    inWorktree(root, SUPERVISORS[supervisor].stop(IMPLEMENT_1))

    await expect(running).rejects.toThrow('no outcome (exit unknown)')
    await gone(pid)
    expect(existsSync(stepFolder(root))).toBe(false)
  })

  it('crashes a step its supervisor did not start, and removes its step folder', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const refusing = {
      ...SUPERVISORS,
      [supervisor]: { ...SUPERVISORS[supervisor], start: () => 'echo refused >&2; exit 1' },
    }
    const { ready, events } = localRunner(root, { supervisor, supervisors: refusing })
    const runner = await ready

    await expect(runner.run(step())).rejects.toThrow('the attempt implement-1 did not start: refused')

    expect(events.at(-1)).toMatchObject({ type: 'step.end', error: 'the attempt implement-1 did not start: refused' })
    expect(existsSync(stepFolder(root))).toBe(false)
  })

  it('crashes a step that answered but ended without its exit code', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const unwritable = session(`echo '${ANSWER}'; mkdir tmp/factory/steps/implement-1/exit.tmp`)
    const { ready, events } = localRunner(root, { session: unwritable, supervisor })
    const runner = await ready

    await expect(runner.run(step())).rejects.toThrow('the session ended without its exit code')

    expect(events.at(-1)).toMatchObject({ type: 'step.end', error: 'the session ended without its exit code' })
    expect(existsSync(stepFolder(root))).toBe(false)
  })

  it('crashes a step that wrote nothing for its maxSilence, and stops it', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const runner = await localRunner(root, { session: session(RECORDS_ITS_PID), supervisor }).ready

    const running = runner.run(step({ maxSilence: 5_000 }))
    await expect(running).rejects.toThrow('the session wrote nothing for 5 s')
    const pid = await recordedPid(root, { onTestFinished })

    await gone(pid)
    expect(runs(root, supervisor)).toBe(false)
    expect(existsSync(stepFolder(root))).toBe(false)
  })

  it('stops a step whose process ignores its hangup and TERM', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const stubborn = session("trap '' HUP TERM; echo $$ > step.pid; while :; do sleep 0.1; done")
    const runner = await localRunner(root, { session: stubborn, supervisor }).ready

    const running = runner.run(step({ maxSilence: 5_000 }))
    await expect(running).rejects.toThrow('the session wrote nothing for 5 s')
    const pid = await recordedPid(root, { onTestFinished })

    await gone(pid)
    expect(runs(root, supervisor)).toBe(false)
  })

  it('stops the step when it is blocked', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const runner = await localRunner(root, { session: session(RECORDS_ITS_PID), supervisor }).ready
    const blocked = new AbortController()

    const running = runner.run(step(), { signal: blocked.signal })
    const pid = await recordedPid(root, { onTestFinished })
    blocked.abort()

    await expect(running).rejects.toThrow('the session was stopped')
    await gone(pid)
    expect(runs(root, supervisor)).toBe(false)
  })

  it('is read from its step folder once it ended while no run followed it', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await (await localRunner(root, { supervisor }).ready).run(step())
    const resumed = localRunner(root)

    await expect((await resumed.ready).rejoin(step())).resolves.toMatchObject({ outcome: { result: 'passed' } })
    const [start] = startOf(resumed.events)
    expect(start).toMatchObject({ supervisor, rejoined: true })
    expect(start === undefined ? [] : await resumed.output(start.attemptId)).toEqual([ANSWER])
  })

  it('is read whole from its step folder once it ended, though its stream outgrows one poll', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    const long = session(`head -c 1100000 /dev/zero | tr '\\0' x | fold -w 1000; echo; echo '${ANSWER}'`)
    await (await localRunner(root, { session: long, supervisor }).ready).run(step())
    const resumed = localRunner(root, { session: long })

    await expect((await resumed.ready).rejoin(step())).resolves.toMatchObject({ outcome: { result: 'passed' } })
    const [start] = startOf(resumed.events)
    const output = start === undefined ? [] : await resumed.output(start.attemptId)
    expect(output).toHaveLength(1101)
    expect(output.at(-1)).toBe(ANSWER)
  })
})

describe.concurrent('the attempts a killed run left in a working copy', () => {
  it('are stopped before the next step starts there, whatever supervisor ran them', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const runner = await localRunner(root, {
      session: session('true', () => ({ outcome: { result: 'passed', decisions: [] }, handoff: {} })),
    }).ready
    await runner.readyWorkingCopy(workingCopyOf(step()))
    const where = worktree(root, id.FIRST_TICKET)
    killingTmux(root, onTestFinished)
    inWorktree(
      root,
      `${TMUX_SERVER} -f /dev/null new-session -d -s step-implement-1 '${OUTLIVES_THE_TEST}' && ${TMUX_SERVER} new-session -d -s other '${OUTLIVES_THE_TEST}'`,
    )
    const left = { name: 'build-1', script: 'tmp/factory/steps/build-1/launch.sh' }
    inWorktree(root, `mkdir -p tmp/factory/steps/build-1 && printf '${OUTLIVES_THE_TEST}\\n' > ${quote(left.script)}`)
    const orphan = spawn('bash', ['-c', none.start(left)], { cwd: where, detached: true, stdio: 'ignore' })
    killingGroup(orphan, onTestFinished)
    const pid = Number(await written(join(gitDir(root), 'bernard-step-build-1.pid')))
    expect(runs(root, 'tmux')).toBe(true)

    await runner.run(step({ ref: anAttemptRef({ step: id.defaultStep('implement'), attempt: 2 }) }))

    expect(runs(root, 'tmux')).toBe(false)
    expect(alive(pid)).toBe(false)
    expect(inWorktree(root, `${TMUX_SERVER} has-session -t =other && echo kept`).trim()).toBe('kept')
  })

  it('are stopped before the worktree’s setup runs', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await (await localRunner(root).ready).readyWorkingCopy(workingCopyOf(step()))
    killingTmux(root, onTestFinished)
    inWorktree(root, `${TMUX_SERVER} -f /dev/null new-session -d -s step-implement-1 '${OUTLIVES_THE_TEST}'`)
    expect(runs(root, 'tmux')).toBe(true)
    const runner = await localRunner(root, {
      worktree: {
        setup: `if ${TMUX_SERVER} has-session -t =step-implement-1 2>/dev/null; then echo alive; else echo stopped; fi >> setup.saw`,
      },
    }).ready

    await runner.run(step({ ref: anAttemptRef({ step: id.defaultStep('implement'), attempt: 2 }) }))

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'setup.saw'), 'utf8')).toBe('stopped\n')
  })
})

describe.concurrent('a step run attached', () => {
  it('is stopped by its held shell on a hangup, though it ignores it', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const deaf = session("trap '' HUP; echo $$ > step.pid; while :; do sleep 0.1; done", () => {
      throw new Error('no outcome')
    })
    const runner = await localRunner(root, { session: deaf }).ready
    const blocked = new AbortController()
    const running = runner
      .run(step({ maxSilence: LONGER_THAN_A_TEST_MS }), { signal: blocked.signal })
      .catch(() => undefined)
    const pid = await recordedPid(root, { onTestFinished })
    await seen(gitDir(root), () => runs(root, 'none'))
    const job = Number(inWorktree(root, 'cat "$(git rev-parse --git-dir)"/bernard-step-*.pid'))
    const held = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(job)], { encoding: 'utf8' }).trim())

    process.kill(held, 'SIGHUP')

    await gone(pid)
    blocked.abort()
    await running
  })
})

describe.concurrent('the pid file of a step run attached', () => {
  const pidScript = 'cat "$(git rev-parse --git-dir)"/bernard-step-*.pid 2>/dev/null || echo none'

  it('goes once the step ended', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)

    await (await localRunner(root).ready).run(step())

    await seen(gitDir(root), () => inWorktree(root, pidScript).trim() === 'none')
  })

  it('stops no step of another working copy, whose process has the pid it names', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await (await localRunner(root).ready).readyWorkingCopy(workingCopyOf(step()))
    const left = { name: 'build-1', script: 'tmp/factory/steps/build-1/launch.sh' }
    const launch = `mkdir -p tmp/factory/steps/build-1 && printf '${OUTLIVES_THE_TEST}\\n' > ${quote(left.script)}`
    inWorktree(root, launch)
    const held = spawn('bash', ['-c', none.start(left)], {
      cwd: worktree(root, id.FIRST_TICKET),
      detached: true,
      stdio: 'ignore',
    })
    killingGroup(held, onTestFinished)
    const pid = Number(await written(join(gitDir(root), 'bernard-step-build-1.pid')))
    execFileSync('bash', ['-c', `${launch} && echo ${pid} > "$(git rev-parse --git-dir)/bernard-step-build-1.pid"`], {
      cwd: root,
    })

    execFileSync('bash', ['-c', none.stopAll('tmp/factory/steps', [])], { cwd: root })

    expect(alive(pid)).toBe(true)
  })
})

const ANSWERS_ONCE_GO = `while [ ! -e go ]; do sleep 0.1; done; echo started; echo '${ANSWER}'`

describe.concurrent('a step a stopped run left, rejoined by the resumed run', () => {
  const leftRunning = async (root: string, supervisor: SupervisorKind) => {
    const where = worktree(root, id.FIRST_TICKET)
    const first = await localRunner(root).ready
    await first.readyWorkingCopy(workingCopyOf(step()))
    await first.workingCopy?.checkpoint(step())
    await supervisedAttempt(shellIn(where), {
      scratch: 'tmp/factory',
      ref: step().ref,
      supervisor: SUPERVISORS[supervisor],
      supervisors: Object.values(SUPERVISORS),
    }).start({
      exports: {},
      command: `sh -c ${quote(`echo $$ > left.pid; ${ANSWERS_ONCE_GO}`)}`,
      merged: false,
    })
    expect(runs(root, supervisor)).toBe(true)
    return where
  }

  it('is followed while it runs under tmux, and its outcome read once it ends', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const where = await leftRunning(root, 'tmux')
    const resumed = localRunner(root, { session: session(ANSWERS_ONCE_GO) })

    const rejoined = (await resumed.ready).rejoin(step())
    await resumed.emitted(() => startOf(resumed.events).length === 1)
    expect(runs(root, 'tmux')).toBe(true)
    writeFileSync(join(where, 'go'), '')

    await expect(rejoined).resolves.toMatchObject({ outcome: { result: 'passed' } })
    const starts = startOf(resumed.events)
    expect(starts).toEqual([expect.objectContaining({ supervisor: 'tmux', rejoined: true })])
    expect(starts[0] === undefined ? [] : await resumed.output(starts[0].attemptId)).toEqual(['started', ANSWER])
  })

  it('is stopped while it still runs attached, and not found, so that it runs again', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await leftRunning(root, 'none')
    const pid = await recordedPid(root, { onTestFinished, file: 'left.pid' })
    const resumed = localRunner(root, { session: session(ANSWERS_ONCE_GO) })

    await expect((await resumed.ready).rejoin(step())).rejects.toBeInstanceOf(StepNotFoundError)

    await gone(pid)
    expect(startOf(resumed.events)).toEqual([])
  })

  it('runs no worktree setup to rejoin it, and the setup before it runs again', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const where = await leftRunning(root, 'none')
    const log = join(root, 'setup.log')
    const setup = { setup: `echo setup >> ${quote(log)}` }
    const resumed = await localRunner(root, { worktree: setup, session: session(ANSWERS_ONCE_GO) }).ready

    await expect(resumed.rejoin(step())).rejects.toBeInstanceOf(StepNotFoundError)
    expect(existsSync(log)).toBe(false)
    writeFileSync(join(where, 'go'), '')
    await resumed.run(step())

    expect(readFileSync(log, 'utf8')).toBe('setup\n')
  })

  it('runs no worktree setup to rejoin it under tmux, to write its handoff, or to check and restore its write scope', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    const where = await leftRunning(root, 'tmux')
    const log = join(root, 'setup.log')
    const resumed = localRunner(root, {
      worktree: { setup: `echo setup >> ${quote(log)}; touch setup.out` },
      session: session(ANSWERS_ONCE_GO),
    })
    const runner = await resumed.ready
    const request = step({ handoffDir: 'docs/features/invoices/.pipeline/01/implement-1' })

    const checkpoint = await runner.workingCopy?.checkpoint(request, { rejoin: true })
    const rejoined = runner.rejoin(request)
    await resumed.emitted(() => startOf(resumed.events).length === 1)
    writeFileSync(join(where, 'go'), '')

    await expect(rejoined).resolves.toMatchObject({ outcome: { result: 'passed' } })
    expect(existsSync(join(where, 'docs/features/invoices/.pipeline/01/implement-1/handoff.json'))).toBe(true)
    const changed = await runner.workingCopy?.changedSince(request, { checkpoint: checkpoint ?? '' })
    await runner.workingCopy?.restore(request, { checkpoint: checkpoint ?? '', paths: ['left.pid'] })

    expect(changed).toContain('left.pid')
    expect(changed).not.toContain('setup.out')
    expect(existsSync(join(where, 'left.pid'))).toBe(false)
    expect(existsSync(log)).toBe(false)
  })

  it('runs no worktree setup to ready its worktree, or pack its files, while it still runs there', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    const where = await leftRunning(root, 'tmux')
    const log = join(root, 'setup.log')
    const runner = await localRunner(root, { worktree: { setup: `echo setup >> ${quote(log)}` } }).ready

    await runner.readyWorkingCopy(workingCopyOf(step()))
    await runner.packFiles(
      ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
      'docs/features/invoices/.pipeline/01/implement-1',
    )

    expect(existsSync(log)).toBe(false)
    expect(runs(root, 'tmux')).toBe(true)
    writeFileSync(join(where, 'go'), '')
  })

  it('stops it, and runs no worktree setup, when tmux cannot be looked for', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await leftRunning(root, 'tmux')
    const log = join(root, 'setup.log')
    const broken = { ...SUPERVISORS, tmux: { ...SUPERVISORS.tmux, probe: 'echo broken >&2; exit 3' } }
    const resumed = localRunner(root, {
      worktree: { setup: `echo setup >> ${quote(log)}` },
      session: session(ANSWERS_ONCE_GO),
      supervisors: broken,
    })

    await expect((await resumed.ready).rejoin(step())).rejects.toThrow(
      'tmux cannot be looked for in invoices-01: broken',
    )

    expect(runs(root, 'tmux')).toBe(false)
    expect(existsSync(log)).toBe(false)
  })

  it('is not found, with a warning, when tmux that ran it is gone', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await leftRunning(root, 'tmux')
    const resumed = localRunner(root, { session: session(ANSWERS_ONCE_GO), supervisors: tmuxGone })

    await expect((await resumed.ready).rejoin(step())).rejects.toBeInstanceOf(StepNotFoundError)

    expect(resumed.events).toContainEqual({
      type: 'warning',
      message: expect.stringContaining('invoices-01 has no tmux any more, which ran implement #1'),
    })
  })

  it('reads back, on a rejoin, the checkpoint taken when it started rather than one of the working copy now', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    const runner = await localRunner(root).ready
    const started = await runner.workingCopy?.checkpoint(step())
    writeFileSync(join(worktree(root, id.FIRST_TICKET), 'changed.txt'), 'meanwhile\n')

    const rejoined = await (await localRunner(root).ready).workingCopy?.checkpoint(step(), { rejoin: true })

    expect(rejoined).toBe(started)
  })

  it('is not found when it left no step folder', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    const runner = await localRunner(root).ready
    await runner.run(step())
    rmSync(stepFolder(root), { recursive: true })

    await expect(runner.rejoin(step())).rejects.toBeInstanceOf(StepNotFoundError)
    await expect(runner.workingCopy?.checkpoint(step(), { rejoin: true })).rejects.toBeInstanceOf(StepNotFoundError)
  })

  it('is not found, and its worktree neither made again nor set up, when its worktree is gone', async ({
    onTestFinished,
  }) => {
    const root = sessionsProject(onTestFinished)
    await (await localRunner(root).ready).run(step())
    git(root, 'worktree', 'remove', '--force', worktree(root, id.FIRST_TICKET))
    const log = join(root, 'setup.log')
    const resumed = await localRunner(root, { worktree: { setup: `echo setup >> ${quote(log)}` } }).ready

    await expect(resumed.rejoin(step())).rejects.toBeInstanceOf(StepNotFoundError)
    await expect(resumed.workingCopy?.checkpoint(step(), { rejoin: true })).rejects.toBeInstanceOf(StepNotFoundError)

    expect(existsSync(worktree(root, id.FIRST_TICKET))).toBe(false)
    expect(existsSync(log)).toBe(false)
  })

  it('is read from its step folder once it ended under tmux, though tmux is gone since', async ({ onTestFinished }) => {
    const root = sessionsProject(onTestFinished)
    await (await localRunner(root, { supervisor: 'tmux' }).ready).run(step())
    const resumed = localRunner(root, { supervisors: tmuxGone })

    await expect((await resumed.ready).rejoin(step())).resolves.toMatchObject({ outcome: { result: 'passed' } })

    expect(startOf(resumed.events)).toEqual([expect.objectContaining({ supervisor: 'tmux', rejoined: true })])
    expect(resumed.events.filter((event) => event.type === 'warning')).toEqual([])
  })
})

describe.concurrent('a local runner set to tmux on a machine without it', () => {
  it('runs its steps attached, with one warning that names the way to stop it', async () => {
    const root = project()
    const { ready, events } = localRunner(root, { supervisor: 'tmux', supervisors: tmuxGone })
    const runner = await ready

    await runner.run(step())
    await runner.run(step({ ref: anAttemptRef({ step: id.defaultStep('implement'), attempt: 2 }) }))

    expect(events.filter((event) => event.type === 'warning')).toEqual([
      {
        type: 'warning',
        message: expect.stringContaining(
          'tmux is not on this machine: the steps run attached this time, and a stopped run runs them again.',
        ),
      },
    ])
    expect(events.filter((event) => event.type === 'warning')[0]).toMatchObject({
      message: expect.stringContaining("supervisor: 'none'"),
    })
    expect(startOf(events).map((event) => event.type === 'step.start' && event.supervisor)).toEqual(['none', 'none'])
  })
})
