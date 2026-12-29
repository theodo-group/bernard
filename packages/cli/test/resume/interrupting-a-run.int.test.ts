import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { alive } from '#cli-test/helpers/machine/processes.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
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
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { command: ${JSON.stringify(command)}, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
})

const CONFIG = config('echo $$ > build.pid; exec sleep 60')

const pids = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(Number) : [])

describe('a run interrupted at its terminal while a command step runs attached', { timeout: 120_000 }, () => {
  it('takes the command with it', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      timeout: 60_000,
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    process.kill(-(run.child.pid ?? 0), 'SIGINT')
    await run.closed

    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 15_000 })
  })
})

describe('a run stopped by a signal to its own process while a command step runs attached', {
  timeout: 120_000,
}, () => {
  it('takes the command with it, as `kill <pid>` stops a detached run', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      timeout: 60_000,
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(alive(pid)).toBe(false)
  })
})

describe('a run whose terminal closed while a command step runs attached', { timeout: 120_000 }, () => {
  it('takes the command with it, though the command ignores its hangup', async ({ onTestFinished }) => {
    const project = cliProject(config("trap '' HUP; echo $$ > build.pid; while :; do sleep 0.2; done"), onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pid')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '', {
      what: 'the build command',
      timeout: 60_000,
    })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(alive(pid)).toBe(true)

    process.kill(-(run.child.pid ?? 0), 'SIGHUP')
    await run.closed

    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 15_000 })
  })
})

describe('a run stopped by a signal while it still exports its spans', { timeout: 120_000 }, () => {
  it('starts no retry of the step it stopped, and records no crash of it', async ({ onTestFinished }) => {
    const unanswered = createServer(() => undefined)
    await new Promise<void>((resolve) => unanswered.listen(0, '127.0.0.1', resolve))
    onTestFinished(() => {
      unanswered.closeAllConnections()
      unanswered.close()
    })
    const address = unanswered.address()
    const endpoint = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
    const project = cliProject(config('echo $$ >> build.pids; exec sleep 60'), onTestFinished)
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pids')
    const run = project.start(['run', 'invoices', '--foreground'], { OTEL_EXPORTER_OTLP_ENDPOINT: endpoint })
    await run.until(() => pids(pidFile).length > 0, { what: 'the build command', timeout: 60_000 })

    run.child.kill('SIGTERM')

    expect(await run.closed).toEqual({ code: 143, signal: null })
    expect(run.output()).toContain("the run's last spans did not reach the backend within 5 s")
    expect(pids(pidFile)).toHaveLength(1)
    expect(pids(pidFile).filter(alive)).toEqual([])
    expect(project.git('log', '--format=%s', 'ticket/invoices-01')).not.toContain('crash')
  })
})

describe('a run stopped from the viewer while a command step runs', { timeout: 180_000 }, () => {
  it('ends as `kill <pid>` ends it, with no crash, and `bernard resume` carries on', async ({ onTestFinished }) => {
    const project = cliProject(
      config('echo $$ >> build.pids; if [ "$(wc -l < build.pids)" -gt 1 ]; then exit 0; fi; exec sleep 60'),
      onTestFinished,
    )
    const pidFile = join(project.cwd, 'tmp/factory/worktrees/invoices-01/build.pids')
    const run = project.start(['run', 'invoices', '--foreground'])
    await run.until(() => pids(pidFile).length > 0, { what: 'the build command', timeout: 60_000 })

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
