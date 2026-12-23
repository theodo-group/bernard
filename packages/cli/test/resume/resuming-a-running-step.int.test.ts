import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, type TestContext } from 'vitest'
import { alive } from '#cli-test/helpers/machine/processes.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordCommits } from '#cli-test/helpers/records/records-on-remote.ts'
import { gated, stoppedWhileBuilding } from '#cli-test/helpers/runs/stopped-run.ts'

const BUILT = 'chore(pipeline): record build #1 of ticket 01'
const CRASHED = 'chore(pipeline): record the crash of build #1 of ticket 01'

const stepFolder = (project: CliProject) =>
  join(project.cwd, 'tmp/factory/worktrees/invoices-01/tmp/factory/steps/build-1')

async function ended(project: CliProject): Promise<void> {
  const deadline = Date.now() + 30_000
  while (!existsSync(join(stepFolder(project), 'exit'))) {
    if (Date.now() > deadline) {
      throw new Error('build #1 never ended')
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const running = (project: CliProject) =>
  execFileSync(
    'bash',
    [
      '-c',
      `tmux -L "bernard-$(pwd -P | cksum | cut -d' ' -f1)" has-session -t =step-build-1 2>/dev/null && echo yes || echo no`,
    ],
    { cwd: join(project.cwd, 'tmp/factory/worktrees/invoices-01'), encoding: 'utf8' },
  ).trim() === 'yes'

const recorded = (project: CliProject) => recordCommits(project.cwd, 'invoices')

const setupLog = ({ onTestFinished }: TestContext) => {
  const folder = tempFolder('bernard-setup-')
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return join(folder, 'setup.log')
}

const setUp = (log: string) => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])

describe.concurrent('resuming a run stopped while a step ran in tmux', { timeout: 120_000 }, () => {
  it('follows the step whose session still runs, and records its result without a crash', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    expect(running(project)).toBe(true)
    const resumed = project.start(['resume', 'invoices', '--foreground'])
    await resumed.until(
      () => resumed.output().includes('ticket 01: build rejoined #1 in invoices-01, supervisor tmux'),
      { what: 'the resumed run rejoining build #1', timeout: 60_000 },
    )
    expect(running(project)).toBe(true)
    project.claude.release('build', '01')

    const { code } = await resumed.closed

    expect(code, resumed.output()).toBe(1)
    expect(resumed.output()).toContain('ticket 01: waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(1)
    expect(recorded(project)).toContain(BUILT)
    expect(recorded(project)).not.toContain(CRASHED)
  })

  it('reads the result of a step that ended while no run followed it, though tmux is gone since', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux', killed: 'alone' })
    project.claude.release('build', '01')
    await ended(project)
    project.withoutTmux()

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01: build rejoined #1 in invoices-01, supervisor tmux')
    expect(project.claude.started('build', '01')).toBe(1)
    expect(recorded(project)).toContain(BUILT)
    expect(recorded(project)).not.toContain(CRASHED)
  })

  it('runs no worktree setup where the feature’s plan it rejoins still runs, only once the next step starts there', async (context) => {
    const log = setupLog(context)
    const project = cliProject(gated('tmux', log), context.onTestFinished)
    project.claude.hang('plan')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => project.claude.started('plan') === 1, { what: 'the session of plan', timeout: 60_000 })
    await project.crash(run)
    rmSync(log, { force: true })
    const feature = join(project.cwd, 'tmp/factory/worktrees/invoices')

    const resumed = project.start(['resume', 'invoices', '--foreground'])
    await resumed.until(() => resumed.output().includes('plan rejoined #1 in invoices,'), {
      what: 'plan rejoined',
      timeout: 60_000,
    })
    expect(setUp(log)).toEqual([])
    project.claude.release('plan')
    const { code } = await resumed.closed

    expect(code, resumed.output()).toBe(1)
    expect(project.claude.started('plan')).toBe(1)
    expect(setUp(log).filter((line) => line === feature)).toHaveLength(1)
    expect(resumed.output()).toContain('the feature: tickets #1 started in invoices')
    expect(setUp(log)).toContain(join(project.cwd, 'tmp/factory/worktrees/invoices-01'))
  })

  it('runs no worktree setup for an event sent to a ticket whose step still runs', async (context) => {
    const log = setupLog(context)
    const project = await stoppedWhileBuilding(context, {
      supervisor: 'tmux',
      killed: 'with its sessions',
      setupLog: log,
    })
    rmSync(log, { force: true })

    const { status, stderr } = await project.bernard([
      'resume',
      'invoices',
      '--ticket',
      '01',
      '--retry',
      '--foreground',
    ])

    expect(status).toBe(1)
    expect(stderr).toContain('ticket 01 waits on no human')
    expect(running(project)).toBe(true)
    expect(setUp(log)).toEqual([])
  })

  it('runs again, as a crash, the step the runner cannot find', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    project.claude.release('build', '01')
    await ended(project)
    rmSync(stepFolder(project), { recursive: true })

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01: waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(recorded(project)).toContain(CRASHED)
  })

  it('refuses, without a terminal, a step tmux ran once tmux is gone, and changes nothing', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    const before = recorded(project)
    project.withoutTmux()

    const { status, stderr } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status).toBe(1)
    expect(stderr).toContain('ticket 01: build #1 ran in tmux, which this machine lacks now')
    expect(stderr).toContain('--restart-attached` restarts it attached')
    expect(recorded(project)).toBe(before)
    expect(project.claude.started('build', '01')).toBe(1)
  })

  it.for<[string, (project: CliProject) => unknown]>([
    [
      'whose worktree is gone',
      (project: CliProject) =>
        project.git('worktree', 'remove', '--force', join(project.cwd, 'tmp/factory/worktrees/invoices-01')),
    ],
    ['whose step folder is gone', (project: CliProject) => rmSync(stepFolder(project), { recursive: true })],
  ])('runs again, as a crash, a step tmux ran %s once tmux is gone', async ([, lose], context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    lose(project)
    project.withoutTmux()

    const resumed = project.start(['resume', 'invoices', '--foreground'])
    await resumed.until(() => project.claude.started('build', '01') === 2, {
      what: 'the second session of build 01',
      timeout: 60_000,
    })
    project.claude.release('build', '01')
    const { code } = await resumed.closed
    const output = resumed.output()

    expect(code, output).toBe(1)
    expect(output).not.toContain('which this machine lacks now')
    expect(output).toContain('ticket 01: waiting on a human at review')
    expect(recorded(project)).toContain(CRASHED)
  })

  it('restarts attached, with --restart-attached, a step tmux ran once tmux is gone', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'tmux' })
    project.withoutTmux()

    const resumed = project.start(['resume', 'invoices', '--restart-attached', '--foreground'])
    await resumed.until(() => project.claude.started('build', '01') === 2, {
      what: 'the second session of build 01',
      timeout: 60_000,
    })
    project.claude.release('build', '01')
    const { code } = await resumed.closed
    const output = resumed.output()

    expect(code, output).toBe(1)
    expect(output).toContain('invoices-01 has no tmux any more, which ran build #1')
    expect(output).toContain('ticket 01: build #2 started in invoices-01, supervisor none')
    expect(output).toContain('ticket 01: waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(recorded(project)).toContain(CRASHED)
  })
})

describe.concurrent.each(['none', 'tmux'] as const)(
  'resuming a run stopped while a step ran under %s',
  (supervisor) => {
    it('reads the result of the step that ended while no run followed it', { timeout: 120_000 }, async (context) => {
      const project = await stoppedWhileBuilding(context, { supervisor, killed: 'alone' })
      project.claude.release('build', '01')
      await ended(project)

      const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

      expect(status, output).toBe(1)
      expect(output).toContain(`ticket 01: build rejoined #1 in invoices-01, supervisor ${supervisor}`)
      expect(output).toContain('ticket 01: waiting on a human at review')
      expect(project.claude.started('build', '01')).toBe(1)
      expect(recorded(project)).toContain(BUILT)
      expect(recorded(project)).not.toContain(CRASHED)
    })
  },
)

describe('resuming a run stopped while a step ran attached', { timeout: 120_000 }, () => {
  it('runs again as a crash the step that ended with the run', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'none' })
    project.claude.release('build', '01')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01: waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(recorded(project)).toContain(CRASHED)
  })

  it('stops the step a run killed alone left running, and runs it again as a crash', async (context) => {
    const project = await stoppedWhileBuilding(context, { supervisor: 'none', killed: 'alone' })
    const [orphan = 0] = project.claude.pids('build', '01')
    expect(alive(orphan)).toBe(true)

    const resumed = project.start(['resume', 'invoices', '--foreground'])
    await resumed.until(() => project.claude.started('build', '01') === 2, {
      what: 'the second session of build 01',
      timeout: 60_000,
    })
    project.claude.release('build', '01')
    const { code } = await resumed.closed

    expect(code, resumed.output()).toBe(1)
    expect(resumed.output()).toContain('ticket 01: waiting on a human at review')
    expect(project.claude.started('build', '01')).toBe(2)
    expect(recorded(project)).toContain(CRASHED)
    expect(alive(orphan)).toBe(false)
  })
})
