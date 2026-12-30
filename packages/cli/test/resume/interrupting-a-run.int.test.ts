import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alive, gone, killListed } from '#cli-test/helpers/machine/processes.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import type { Started } from '#cli-test/helpers/runs/bernard-cli.ts'
import { viewerOn } from '#cli-test/helpers/runs/viewer-actions.ts'

const config = (command: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    commandTimeout: '1h',
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: ${JSON.stringify(command)}, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
})

const CONFIG = config('echo $$ > build.pid; exec sleep 3600')

// WARNING: a file just created is still empty, and Number('') is 0, the pid that stands for this process's own group.
const pids = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : []

const signalGroup = ({ child }: Started, signal: NodeJS.Signals) => {
  if (child.pid === undefined) {
    throw new Error('the run did not start')
  }
  process.kill(-child.pid, signal)
}

describe('a run interrupted at its terminal while a command step runs attached', () => {
  it('takes the command with it', async ({ onTestFailed, onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    signalGroup(run, 'SIGINT')
    await run.closed

    await gone(pid)
  })
})

describe('a run stopped by a signal to its own process while a command step runs attached', () => {
  it('takes the command with it, as `kill <pid>` stops a detached run', async ({ onTestFailed, onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(alive(pid)).toBe(false)
  })
})

describe('a run whose terminal closed while a command step runs attached', () => {
  it('takes the command with it, though the command ignores its hangup', async ({ onTestFailed, onTestFinished }) => {
    const project = cliProject(config("trap '' HUP; echo $$ > build.pid; while :; do sleep 0.2; done"), onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    signalGroup(run, 'SIGHUP')
    await run.closed

    await gone(pid)
  })
})

describe('a run stopped by a signal while it still exports its spans', () => {
  it('starts no retry of the step it stopped, and records no crash of it', async ({ onTestFailed, onTestFinished }) => {
    const unanswered = createServer(() => undefined)
    await new Promise<void>((resolve) => unanswered.listen(0, '127.0.0.1', resolve))
    onTestFinished(() => {
      unanswered.closeAllConnections()
      unanswered.close()
    })
    const address = unanswered.address()
    const endpoint = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
    const project = cliProject(config('echo $$ >> build.pids; exec sleep 3600'), onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pids')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'], { OTEL_EXPORTER_OTLP_ENDPOINT: endpoint })
    await run.reached(() => pids(pidFile).length > 0, {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })

    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(run.output()).toContain("the run's last spans did not reach the backend within 5 s")
    expect(pids(pidFile)).toHaveLength(1)
    expect(pids(pidFile).filter(alive)).toEqual([])
    expect(project.git('log', '--format=%s', 'ticket/invoices-01')).not.toContain('crash')
  })
})

describe('a run stopped from the viewer while a command step runs', () => {
  it('ends as `kill <pid>` ends it, with no crash, and `bernard resume` carries on', async ({
    onTestFailed,
    onTestFinished,
  }) => {
    const project = cliProject(
      config('echo $$ >> build.pids; if [ "$(wc -l < build.pids)" -gt 1 ]; then exit 0; fi; exec sleep 3600'),
      onTestFinished,
    )
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pids')
    onTestFailed(() => killListed(pidFile))
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.reached(() => pids(pidFile).length > 0, {
      what: 'the build command',
      signals: [...project.signals, dirname(pidFile)],
    })

    const viewer = await viewerOn(project, onTestFinished)

    expect(await viewer.stop('invoices')).toEqual({ stopped: 'invoices', pid: run.child.pid })
    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(await viewer.statuses('invoices')).toEqual(['interrupted'])
    expect(pids(pidFile)).toHaveLength(1)
    expect(pids(pidFile).filter(alive)).toEqual([])
    expect(project.git('log', '--format=%s', 'ticket/invoices-01')).not.toContain('crash')

    const resumed = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(resumed.status, resumed.output).toBe(0)
    expect(pids(pidFile)).toHaveLength(2)
    expect(await viewer.statuses('invoices')).toEqual(['done', 'interrupted'])
  })
})
