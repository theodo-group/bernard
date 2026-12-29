import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, type TestContext } from 'vitest'
import { git } from '#cli-test/helpers/machine/git.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { remoteOf } from '#cli-test/helpers/projects/local-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'
import type { Finished } from '#cli-test/helpers/runs/bernard-cli.ts'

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
    scopes: { build: { write: ['src/**'] } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'ticket-report' }, 'ticket-report': { segment: 'ticket-report', exits: { reported: 'DONE' } } } } } },
  },
} }
`,
}

// The pipeline parks a failed step at once
const ATTEMPTS = 1
const WORKFLOW = '.github/workflows/x.yml'
const DOC = 'docs/café "x".md'
const RECORD = 'docs/features/invoices/.pipeline/01'
const DASHED = '-x.md'

// biome-ignore lint/style/noProcessEnv: `pnpm demo:allow` sets BERNARD_DEMO to print what a human types and reads
const demo = process.env.BERNARD_DEMO !== undefined

function invoices({ onTestFinished }: TestContext): CliProject {
  const project = cliProject(CONFIG, onTestFinished)
  project.claude.answerTickets({ id: '01' })
  const shown = async (args: string[]): Promise<Finished> => {
    const result = await project.bernard(args)
    if (['status', 'resume'].includes(args[0] ?? '')) {
      process.stdout.write(`$ bernard ${args.join(' ')}\n${result.stdout}${result.stderr}\n`)
    }
    return result
  }
  return demo ? { ...project, bernard: shown } : project
}

async function wroteOutsideItsScope(context: TestContext, alsoWrites: string[] = []): Promise<CliProject> {
  const project = invoices(context)
  project.claude.write('build', { path: WORKFLOW, content: 'name: ci\n' })
  for (const path of alsoWrites) {
    project.claude.write('build', { path, content: '# x\n' })
  }
  project.claude.write('build', { path: 'src/app.ts', content: 'export {}\n' })
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('ticket 01  build waiting for a retry: wrote outside its write scope')
  return project
}

const worktree = (project: CliProject, file: string) => join(project.cwd, 'tmp/factory/worktrees/invoices-01', file)
const log = (project: CliProject) => recordFile(project.cwd, `${RECORD}/log.jsonl`) ?? ''
const allowLines = (project: CliProject) =>
  log(project)
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((line) => line.kind === 'event' && line.event.type === 'allow')

describe('bernard resume --allow', { timeout: 120_000 }, () => {
  it('records the allowance, puts back only the restored file it covers, and runs the step again as the next attempt', async (context) => {
    const project = await wroteOutsideItsScope(context, [DOC])
    const { bernard, claude, git } = project
    expect(existsSync(worktree(project, WORKFLOW))).toBe(false)
    const patch = recordFile(project.cwd, `${RECORD}/build-${ATTEMPTS}/out-of-scope.patch`) ?? ''
    expect(patch).toContain(WORKFLOW)
    expect(patch).toContain(String.raw`docs/caf\303\251 \"x\".md`)
    const status = (await bernard(['status', 'invoices'])).stdout
    expect(status).toContain(`-t 01 --retry`)
    expect(status).toContain(`-t 01 --allow=${WORKFLOW} --allow='${DOC}'`)
    rmSync(join(project.root, 'claude/writes'), { recursive: true })

    const allowed = await bernard(['resume', 'invoices', '-t', '01', `--allow=${WORKFLOW}`, '--foreground'])

    expect(allowed.status, allowed.output).toBe(1)
    expect(allowed.stdout).toContain('ticket 01  waiting on a human at review')
    expect(allowLines(project)).toEqual([
      expect.objectContaining({
        at: expect.any(String),
        event: { type: 'allow', paths: [WORKFLOW], by: 'Bernard', step: 'build' },
      }),
    ])
    expect(readFileSync(worktree(project, WORKFLOW), 'utf8')).toBe('name: ci\n')
    expect(existsSync(worktree(project, DOC))).toBe(false)
    expect(claude.started('build', '01')).toBe(ATTEMPTS + 1)
    git('fetch', '-q', 'origin', '+refs/heads/bernard/records:refs/remotes/origin/bernard/records')
    expect(git('log', '--format=%s', 'origin/bernard/records')).toContain(
      `chore(pipeline): record build #${ATTEMPTS + 1} of ticket 01`,
    )
  })

  it("prints an agent's error on one line, and suggests the allowance of a file named like an option in a form the resume takes", async (context) => {
    const project = invoices(context)
    project.claude.block('build', 'needs a file\nticket 02  DONE\u001b[2K')
    project.claude.write('build', { path: DASHED, content: '# x\n' })
    const run = await project.bernard(['run', 'invoices', '--foreground'])
    expect(run.status, run.output).toBe(1)

    const status = (await project.bernard(['status', 'invoices'])).stdout

    for (const output of [run.output, status]) {
      expect(output).toContain(
        `ticket 01  build waiting for a retry: needs a file ticket 02 DONE\\u001b[2K the orchestrator restored, outside the write scope (src/**): ${DASHED}`,
      )
      expect(output).not.toContain('\u001b')
      expect(output).not.toMatch(/^\s*ticket 02/m)
      expect(output).toContain(`-t 01 --allow=${DASHED}`)
    }
    project.claude.unblock('build')
    rmSync(join(project.root, 'claude/writes'), { recursive: true })

    const allowed = await project.bernard(['resume', 'invoices', '-t', '01', `--allow=${DASHED}`, '--foreground'])

    expect(allowed.status, allowed.output).toBe(1)
    expect(allowLines(project)).toEqual([
      expect.objectContaining({ event: { type: 'allow', paths: [DASHED], by: 'Bernard', step: 'build' } }),
    ])
    expect(readFileSync(worktree(project, DASHED), 'utf8')).toBe('# x\n')
    expect(allowed.stdout).toContain('ticket 01  waiting on a human at review')
  })

  it('allows an arbitrary glob, and a step that returned blocked, with no patch to put back', async (context) => {
    const project = invoices(context)
    project.claude.block('build')
    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)
    project.claude.unblock('build')
    project.claude.write('build', { path: WORKFLOW, content: 'name: ci\n' })

    const allowed = await project.bernard(['resume', 'invoices', '-t', '01', '--allow', '.github/**', '--foreground'])

    expect(allowed.status, allowed.output).toBe(1)
    expect(allowLines(project)).toEqual([
      expect.objectContaining({ event: { type: 'allow', paths: ['.github/**'], by: 'Bernard', step: 'build' } }),
    ])
    expect(project.claude.started('build', '01')).toBe(2)
    expect(allowed.stdout).toContain('ticket 01  waiting on a human at review')
  })

  it('refuses a file changed since the restore, naming it, and records nothing', async (context) => {
    const project = await wroteOutsideItsScope(context)
    writeFileSync(worktree(project, WORKFLOW), 'name: other\n')
    const before = log(project)

    const refused = await project.bernard(['resume', 'invoices', '-t', '01', '--allow', WORKFLOW, '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain(WORKFLOW)
    expect(refused.stderr).toContain('cannot be put back')
    expect(log(project)).toBe(before)
    expect(project.claude.started('build', '01')).toBe(ATTEMPTS)
  })

  it('refuses the patch of a file that holds a secret, naming the rule, and commits none of it', async (context) => {
    const project = invoices(context)
    project.claude.write('build', { path: WORKFLOW, content: `token: ghp_${'a'.repeat(36)}\n` })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('matches the rule github-key')
    expect(output).not.toContain('ghp_aaaa')
    expect(project.git('log', '--all', '-p')).not.toContain('ghp_aaaa')
    expect(git(remoteOf(project.cwd).trim(), 'log', '--all', '-p')).not.toContain('ghp_aaaa')
    expect(git(join(project.cwd, 'tmp/factory/records/invoices'), 'log', '--all', '-p')).not.toContain('ghp_aaaa')
    expect(recordFile(project.cwd, `${RECORD}/build-${ATTEMPTS}/out-of-scope.patch`)).toBeUndefined()
    expect(existsSync(worktree(project, WORKFLOW))).toBe(false)
  })

  it('refuses --allow without --ticket, with another event flag, or for an absolute path, and records nothing', async (context) => {
    const project = await wroteOutsideItsScope(context)
    const { bernard } = project
    const before = log(project)

    const alone = await bernard(['resume', 'invoices', '--allow', WORKFLOW, '--foreground'])
    const twice = await bernard(['resume', 'invoices', '-t', '01', '--allow', WORKFLOW, '--retry', '--foreground'])
    const absolute = await bernard(['resume', 'invoices', '-t', '01', '--allow', '/etc/passwd', '--foreground'])

    expect(alone.status).toBe(2)
    expect(alone.stderr).toContain('--allow needs --ticket')
    expect(twice.status).toBe(2)
    expect(twice.stderr).toContain('one human event per call: --retry, --allow')
    expect(absolute.status).toBe(2)
    expect(absolute.stderr).toContain('relative path')
    expect(allowLines(project)).toEqual([])
    expect(log(project)).toBe(before)
  })

  it('refuses --allow for a ticket the feature does not have, and records nothing', async (context) => {
    const project = await wroteOutsideItsScope(context)
    const before = log(project)

    const unknownTicket = await project.bernard(['resume', 'invoices', '-t', '02', '--allow', WORKFLOW, '--foreground'])

    expect(unknownTicket.status).toBe(1)
    expect(unknownTicket.stderr).toContain('has no ticket 02')
    expect(allowLines(project)).toEqual([])
    expect(log(project)).toBe(before)
  })

  it('is not refused when the file was already put back, as after a crash that followed the put-back', async (context) => {
    const project = await wroteOutsideItsScope(context)
    writeFileSync(worktree(project, WORKFLOW), 'name: ci\n')

    const allowed = await project.bernard(['resume', 'invoices', '-t', '01', '--allow', WORKFLOW, '--foreground'])

    expect(allowed.status, allowed.output).toBe(1)
    expect(allowed.stdout).toContain('ticket 01  waiting on a human at review')
    expect(allowLines(project)).toHaveLength(1)
    expect(readFileSync(worktree(project, WORKFLOW), 'utf8')).toBe('name: ci\n')
  })

  it('puts back the latest patch of the attempt when it saved several', async (context) => {
    const project = await wroteOutsideItsScope(context)
    rmSync(join(project.root, 'claude/writes'), { recursive: true })
    const folder = worktree(project, `${RECORD}/build-${ATTEMPTS}`)
    writeFileSync(
      join(folder, 'out-of-scope-2.patch'),
      `diff --git a/${WORKFLOW} b/${WORKFLOW}\nnew file mode 100644\n--- /dev/null\n+++ b/${WORKFLOW}\n@@ -0,0 +1 @@\n+name: two\n`,
    )
    project.git('-C', worktree(project, ''), 'add', '-A')
    project.git('-C', worktree(project, ''), 'commit', '-q', '-m', 'a second patch')

    const allowed = await project.bernard(['resume', 'invoices', '-t', '01', '--allow', WORKFLOW, '--foreground'])

    expect(allowed.status, allowed.output).toBe(1)
    expect(readFileSync(worktree(project, WORKFLOW), 'utf8')).toBe('name: two\n')
  })

  it('refuses an allowance for a ticket parked on a gate, listing the command that fits', async (context) => {
    const project = await wroteOutsideItsScope(context)
    const { bernard } = project
    rmSync(join(project.root, 'claude/writes'), { recursive: true })
    expect((await bernard(['resume', 'invoices', '-t', '01', '--retry', '--foreground'])).stdout).toContain(
      'waiting on a human at review',
    )
    const before = log(project)

    const refused = await bernard(['resume', 'invoices', '-t', '01', '--allow', WORKFLOW, '--foreground'])

    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('waits for no allowance')
    expect(refused.stderr).toContain('--approve')
    expect(log(project)).toBe(before)
  })

  it('prints no --allow line for a step that failed otherwise', async (context) => {
    const project = invoices(context)
    project.claude.block('build')

    expect((await project.bernard(['run', 'invoices', '--foreground'])).status).toBe(1)

    const status = (await project.bernard(['status', 'invoices'])).stdout
    expect(status).toContain('-t 01 --retry')
    expect(status).not.toContain('--allow')
  })
})
