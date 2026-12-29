import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'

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

// biome-ignore lint/style/noProcessEnv: `pnpm demo:scope-check` sets BERNARD_DEMO to print what the scenarios show
const demo = process.env.BERNARD_DEMO !== undefined

function say(line: string): void {
  if (demo) {
    process.stdout.write(`${line}\n`)
  }
}

function refusingGit(project: CliProject, failures: number): { refusing: string; diffs: () => number } {
  const counter = join(project.root, 'git-failures')
  writeFileSync(counter, String(failures))
  const refusing = join(project.root, 'refuse-diff')
  const served = join(project.root, 'git-diffs')
  writeFileSync(served, '')
  const shim = join(project.claude.bin, 'git')
  writeFileSync(
    shim,
    `#!/bin/sh
case "$*" in *"diff --no-renames --name-only"*)
  echo diff >> ${served}
  left=$(cat ${counter})
  if [ "$left" -gt 0 ]; then echo $((left - 1)) > ${counter}; echo "diff refused by the shim" >&2; exit 1; fi
  if [ -e ${refusing} ]; then echo "diff refused by the shim" >&2; exit 1; fi;;
esac
exec /usr/bin/git "$@"
`,
  )
  chmodSync(shim, 0o755)
  return { refusing, diffs: () => readFileSync(served, 'utf8').split('\n').filter(Boolean).length }
}

describe('the write scope check as a step of its own', { timeout: 120_000 }, () => {
  it('recovers from two failures of git with the one session', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const { diffs } = refusingGit(project, 2)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    expect(output).not.toMatch(/build #\d+ crashed/)
    expect(project.claude.started('build', '01')).toBe(1)
    expect(diffs()).toBe(3)
    say('the scope check recovered from 2 failures of git, with 1 session')
  })

  it('blocks a step whose check keeps failing, and a retry checks again and routes the outcome with no second session', async ({
    onTestFinished,
  }) => {
    const project = cliProject(CONFIG, onTestFinished)
    const { refusing, diffs } = refusingGit(project, 0)
    writeFileSync(refusing, '')

    const blocked = await project.bernard(['run', 'invoices', '--foreground'])

    expect(blocked.status, blocked.output).toBe(1)
    expect(blocked.output).toContain('diff refused by the shim')
    expect(blocked.output).not.toMatch(/build #\d+ crashed/)
    expect(project.claude.started('build', '01')).toBe(1)
    const diffsWhenBlocked = diffs()
    expect(diffsWhenBlocked).toBeGreaterThan(0)
    say('the scope check blocked the step on the git error, with 1 session')

    rmSync(refusing)
    const retried = await project.bernard(['resume', 'invoices', '-t', '01', '--retry', '--foreground'])

    expect(retried.status, retried.output).toBe(0)
    expect(project.claude.started('build', '01')).toBe(1)
    expect(diffs()).toBeGreaterThan(diffsWhenBlocked)
    say('bernard resume --retry checked again and routed the outcome, with 1 session in total')
  })

  it('passes a step that writes a file with an accented name in its scope', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.write('build', { path: 'src/café.ts', content: 'export {}\n' })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(0)
    expect(project.claude.started('build', '01')).toBe(1)
  })
})
