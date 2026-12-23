import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { factoryVersion } from '#cli/overlay/factory-version.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { recordFile } from '#cli-test/helpers/records/records-on-remote.ts'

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
    delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const VERSION = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../package.json'), 'utf8')).version

const startLines = (cwd: string) =>
  (recordFile(cwd, 'docs/features/invoices/.pipeline/feature/log.jsonl') ?? '')
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((line) => line.kind === 'start')

function scratch(): { dir: string; git: (...args: string[]) => string; remove: () => void } {
  const dir = tempFolder('factory-version-')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  return { dir, git, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('a run records the factory it runs with', { timeout: 120_000 }, () => {
  it('on its start line: the factory version, and the last commit of the overlay', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    writeFileSync(join(project.cwd, 'README.md'), 'Acme\n')
    const overlay = project.git('log', '-1', '--format=%H')
    project.git('add', 'README.md')
    project.git('commit', '-qm', 'docs: a commit outside the overlay')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(overlay).toMatch(/^[0-9a-f]{40}$/)
    expect(startLines(project.cwd)).toEqual([
      expect.objectContaining({ kind: 'start', factory: { version: VERSION, overlay } }),
    ])
  })

  it('and a resume leaves its start line as it was, though the overlay changed since', async ({ onTestFinished }) => {
    const project = cliProject(CONFIG, onTestFinished)
    project.claude.answerTickets({ id: '01' })
    await project.bernard(['run', 'invoices', '--foreground'])
    const before = startLines(project.cwd)
    writeFileSync(join(project.cwd, '.factory/notes.md'), 'a change of the overlay\n')
    project.git('add', '.factory/notes.md')
    project.git('commit', '-qm', 'chore: change the overlay')

    const { output } = await project.bernard(['resume', 'invoices', '--foreground'])

    expect(output).toContain('ticket 01  waiting on a human at review')
    expect(before).toEqual([expect.objectContaining({ factory: expect.objectContaining({ version: VERSION }) })])
    expect(startLines(project.cwd)).toEqual(before)
  })

  it('with no overlay commit outside a git repository', async ({ onTestFinished }) => {
    const { dir, remove } = scratch()
    onTestFinished(remove)

    expect(await factoryVersion(dir)).toEqual({ version: VERSION })
  })

  it('with no overlay commit when no commit touched the overlay', async ({ onTestFinished }) => {
    const { dir, git, remove } = scratch()
    onTestFinished(remove)
    git('init', '-q', '-b', 'main')
    writeFileSync(join(dir, 'README.md'), 'Acme\n')
    git('add', 'README.md')
    git('-c', 'user.name=Bernard', '-c', 'user.email=bernard@example.com', 'commit', '-qm', 'init')

    expect(await factoryVersion(dir)).toEqual({ version: VERSION })
  })
})
