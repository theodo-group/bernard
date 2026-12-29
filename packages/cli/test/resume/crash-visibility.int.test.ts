import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { stepEnds } from '#cli-test/helpers/records/trace.ts'

const CONFIG = {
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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
    scopes: { build: { write: ['src/**'] } },
  },
} }
`,
}

const PLAN_CONFIG = {
  ...CONFIG,
  pipelines: CONFIG.pipelines.replace("build: { write: ['src/**'] }", "plan: { write: ['docs/**'] }"),
}

const COMMAND_CONFIG = {
  ...CONFIG,
  pipelines: CONFIG.pipelines.replace(
    "build: { prompt: 'build', onPass: 'ticket-report' }",
    "build: { command: 'exit 127', onPass: 'ticket-report' }",
  ),
}

describe('a step that crashes outside its session', { timeout: 120_000 }, () => {
  it('shows each crash in the progress and in the trace, and runs again as the next attempt', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const shim = join(project.claude.bin, 'git')
    writeFileSync(
      shim,
      '#!/bin/sh\ncase "$*" in *"factory checkpoint"*) echo "refused by the shim" >&2; exit 1;; esac\nexec /usr/bin/git "$@"\n',
    )
    chmodSync(shim, 0o755)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    for (const attempt of [1, 2, 3]) {
      expect(output).toMatch(new RegExp(`ticket 01: build #${attempt} crashed: .*refused by the shim`))
    }
    expect(project.claude.started('build', '01')).toBe(0)
    const crashes = stepEnds(project.cwd, 'build')
    expect(crashes.map((event) => [event.request?.attempt, event.error])).toEqual([
      [1, expect.stringContaining('refused by the shim')],
      [2, expect.stringContaining('refused by the shim')],
      [3, expect.stringContaining('refused by the shim')],
    ])
  })

  it('writes the crash of a command step once, as its runner told it', async ({ onTestFinished }) => {
    const project = cliProject(COMMAND_CONFIG, onTestFinished)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output.match(/ticket 01: build #1 crashed/g)).toHaveLength(1)
    const ends = stepEnds(project.cwd, 'build').filter((event) => event.attempt === 1)
    expect(ends).toHaveLength(1)
    expect(ends[0]?.error).toContain('the command crashed (exit 127)')
  })

  it('shows the crash of an upstream step as the feature’s', async ({ onTestFinished }) => {
    const project = cliProject(PLAN_CONFIG, onTestFinished)
    const shim = join(project.claude.bin, 'git')
    writeFileSync(
      shim,
      '#!/bin/sh\ncase "$*" in *"factory checkpoint"*) echo "refused by the shim" >&2; exit 1;; esac\nexec /usr/bin/git "$@"\n',
    )
    chmodSync(shim, 0o755)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toMatch(/feature: plan #1 crashed: .*refused by the shim/)
    const ends = stepEnds(project.cwd, 'plan')
    expect(ends[0]).toMatchObject({ attempt: 1, error: expect.stringContaining('refused by the shim') })
    expect(ends[0]).not.toHaveProperty('where')
  })

  it('fails a tickets step whose tickets the delivery cannot schedule, and reruns it with the reason', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.answerTickets({ id: '01', dependsOn: ['99'] })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('tickets #2 started in invoices, sent by tickets (invalid-tickets)')
    expect(output).toContain('depends on unknown tickets: 99')
    expect(output).not.toContain('crashed')
    const ends = stepEnds(project.cwd, 'tickets').filter((event) => event.attempt === 1)
    expect(ends).toHaveLength(1)
    expect(ends[0]?.outcome?.result).toBe('passed')
  })
})

describe('a write scope check that keeps failing', () => {
  it('blocks a step whose write scope check keeps failing, and a retry restores what a person wrote outside the scope', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const refusing = join(project.root, 'refuse-diff')
    writeFileSync(refusing, '')
    const copy = join(project.root, 'working-copy')
    const shim = join(project.claude.bin, 'git')
    writeFileSync(
      shim,
      `#!/bin/sh\ncase "$*" in *"diff --no-renames --name-only"*) if [ -e ${refusing} ]; then pwd > ${copy}; echo "diff refused by the shim" >&2; exit 1; fi;; esac\nexec /usr/bin/git "$@"\n`,
    )
    chmodSync(shim, 0o755)

    const blocked = await project.bernard(['run', 'invoices', '--foreground'])

    expect(blocked.status, blocked.output).toBe(1)
    expect(blocked.output).toContain('diff refused by the shim')
    expect(blocked.output).not.toMatch(/build #\d+ crashed/)
    expect(project.claude.started('build', '01')).toBe(1)

    rmSync(refusing)
    const stray = join(readFileSync(copy, 'utf8').trim(), 'stray.txt')
    writeFileSync(stray, 'written by a person')
    const retried = await project.bernard(['resume', 'invoices', '-t', '01', '--retry', '--foreground'])

    expect(retried.status, retried.output).toBe(0)
    expect(project.claude.started('build', '01')).toBe(2)
    expect(existsSync(stray)).toBe(false)
  })
})
