import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HandoffName } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it } from 'vitest'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { localRunner, machine, project, step, worktree } from '#cli-test/helpers/projects/local-project.ts'

describe.concurrent('the setup of a worktree', { timeout: 60_000 }, () => {
  it('sets up a new worktree once, before its first step', async () => {
    const root = project()
    const { ready, events } = localRunner(root, { worktree: { setup: 'echo "$PWD" >> setup.log' } })
    const runner = await ready

    await runner.run(step())
    await runner.run(
      step({
        ref: anAttemptRef({ step: id.defaultStep('validate') }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('validate'),
      }),
    )

    const where = worktree(root, id.FIRST_TICKET)
    expect(readFileSync(join(where, 'setup.log'), 'utf8').trim().split('\n')).toHaveLength(1)
    // The first session found the setup done.
    expect(readFileSync(join(where, 'implement.setup'), 'utf8').trim()).toBe(
      readFileSync(join(where, 'implement.where'), 'utf8').trim(),
    )
    expect(events.filter((event) => event.type === 'environment')).toEqual([
      { type: 'environment', where: 'invoices-01', action: 'create' },
    ])
  })

  it('sets up again the worktree a resumed run reuses', async () => {
    const root = project()
    const setup = { setup: 'echo "$PWD" >> setup.log' }
    await (await localRunner(root, { worktree: setup }).ready).run(step())
    const { ready, events } = localRunner(root, { worktree: setup })

    await (await ready).run(
      step({
        ref: anAttemptRef({ step: id.defaultStep('validate') }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('validate'),
      }),
    )

    expect(
      readFileSync(join(worktree(root, id.FIRST_TICKET), 'setup.log'), 'utf8')
        .trim()
        .split('\n'),
    ).toHaveLength(2)
    expect(events.filter((event) => event.type === 'environment')).toEqual([
      { type: 'environment', where: 'invoices-01', action: 'start' },
    ])
  })

  it('fails the step when the setup fails, says why, and sets the worktree up again on the next attempt', async () => {
    const root = project()
    // Logs each run, and fails the first time only.
    const setup = 'echo "$PWD" >> setup.log; [ "$(wc -l < setup.log)" -gt 1 ] && exit 0; echo "no database" >&2; exit 3'
    const { ready, events } = localRunner(root, { worktree: { setup } })
    const runner = await ready

    await expect(runner.run(step())).rejects.toThrow(/setup failed \(exit 3\): no database/)
    expect(events).toContainEqual({
      type: 'environment',
      where: 'invoices-01',
      action: 'create',
      error: 'setup failed (exit 3): no database',
    })
    expect(events.some((event) => event.type === 'step.start')).toBe(false)

    await expect(
      runner.run(step({ ref: anAttemptRef({ step: id.defaultStep('implement'), attempt: 2 }) })),
    ).resolves.toMatchObject({ outcome: { result: 'passed' } })
    expect(
      readFileSync(join(worktree(root, id.FIRST_TICKET), 'setup.log'), 'utf8')
        .trim()
        .split('\n'),
    ).toHaveLength(2)
  })

  it('reports a failed setup as the creation of a worktree that a git script made first, not set up', async () => {
    const root = project()
    const { ready, events } = localRunner(root, { worktree: { setup: 'echo "no database" >&2; exit 3' } })
    const runner = await ready
    await runner.readyWorkingCopy(workingCopyOf(step()))

    await expect(runner.run(step())).rejects.toThrow(/setup failed \(exit 3\): no database/)

    expect(events.filter((event) => event.type === 'environment')).toEqual([
      { type: 'environment', where: 'invoices-01', action: 'create' },
      { type: 'environment', where: 'invoices-01', action: 'create', error: 'setup failed (exit 3): no database' },
    ])
  })

  it('copies the ignored files the globs match into a new worktree, before its setup', async () => {
    const root = project()
    writeFileSync(join(root, '.gitignore'), 'tmp/\n.env\nsecrets/\n')
    git(root, 'commit', '-q', '-am', 'ignore the local files')
    writeFileSync(join(root, '.env'), 'KEY=checkout\n')
    mkdirSync(join(root, 'secrets'))
    writeFileSync(join(root, 'secrets/key.pem'), 'key\n')
    // A tracked file the globs match, changed in the checkout: the worktree keeps its branch's.
    writeFileSync(join(root, 'README.md'), 'uncommitted\n')
    const runner = await localRunner(root, {
      worktree: { copy: ['.env', 'secrets', '*.md'], setup: 'cat .env > setup.saw' },
    }).ready

    await runner.run(step())

    const where = worktree(root, id.FIRST_TICKET)
    expect(readFileSync(join(where, 'setup.saw'), 'utf8')).toBe('KEY=checkout\n')
    expect(readFileSync(join(where, 'secrets/key.pem'), 'utf8')).toBe('key\n')
    expect(readFileSync(join(where, 'README.md'), 'utf8')).toBe('hello\n')
  })

  it('copies an ignored file whose name git quotes', async () => {
    const root = project()
    writeFileSync(join(root, '.gitignore'), 'tmp/\n*.pem\n')
    git(root, 'commit', '-q', '-am', 'ignore the keys')
    writeFileSync(join(root, 'clé "x".pem'), 'key\n')
    const runner = await localRunner(root, { worktree: { copy: ['*.pem'] } }).ready

    await runner.run(step())

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), 'clé "x".pem'), 'utf8')).toBe('key\n')
  })

  it('leaves the copies of a worktree a resumed run reuses as they are', async () => {
    const root = project()
    writeFileSync(join(root, '.gitignore'), 'tmp/\n.env\n')
    git(root, 'commit', '-q', '-am', 'ignore the local files')
    writeFileSync(join(root, '.env'), 'KEY=checkout\n')
    await (await localRunner(root, { worktree: { copy: ['.env'] } }).ready).run(step())
    writeFileSync(join(worktree(root, id.FIRST_TICKET), '.env'), 'KEY=ticket\n')
    const resumed = await localRunner(root, { worktree: { copy: ['.env'] } }).ready

    await resumed.run(
      step({
        ref: anAttemptRef({ step: id.defaultStep('validate') }),
        prompt: { params: {} },
        subagents: [],
        handoff: HandoffName.parse('validate'),
      }),
    )

    expect(readFileSync(join(worktree(root, id.FIRST_TICKET), '.env'), 'utf8')).toBe('KEY=ticket\n')
  })
})

describe.concurrent('the checks the local runner makes before its first step', { timeout: 60_000 }, () => {
  it('refuses a machine without `timeout`', async () => {
    const root = project()
    const bin = tempFolder('bernard-no-timeout-')
    for (const tool of ['git', 'bash']) {
      symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), join(bin, tool))
    }

    await expect(localRunner(root, { env: { ...machine, PATH: bin } }).ready).rejects.toThrow(
      /runs command steps under a `timeout` that takes `-s` and `-k`/,
    )
  })

  it('accepts a `timeout` that rejects `--version` but takes `-s` and `-k`, as macOS ships', async () => {
    const root = project()
    const bin = tempFolder('bernard-bsd-timeout-')
    for (const tool of ['git', 'bash']) {
      symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), join(bin, tool))
    }
    writeFileSync(
      join(bin, 'timeout'),
      '#!/usr/bin/env bash\n[ "$1" = -s ] && [ "$3" = -k ] || exit 1\nshift 5\n"$@"\n',
      { mode: 0o755 },
    )

    await expect(localRunner(root, { env: { ...machine, PATH: bin } }).ready).resolves.toBeDefined()
  })

  it('refuses a scratch folder that git does not ignore', async () => {
    const root = project()
    writeFileSync(join(root, '.gitignore'), '')

    await expect(localRunner(root).ready).rejects.toThrow(/tmp\/factory, which git must ignore/)
  })
})

describe.concurrent('the setup of a worktree before a step with a write scope', { timeout: 120_000 }, () => {
  it('is no change of the step: the step passes, and what the setup wrote stays', async ({ onTestFinished }) => {
    const setup = "echo built >> setup.out; echo '# set up' >> .gitignore"
    const project = cliProject(
      {
        config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', worktree: { setup: ${JSON.stringify(setup)} } } },
  defaultPipeline: 'main',
}
`,
        pipelines: `export default { pipelines: {
  main: {
    scopes: { build: { write: ['src/**'] } },
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
      },
      onTestFinished,
    )
    project.claude.write('build', { path: 'src/invoice.ts', content: 'export {}\n' })

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).toBe(1)
    expect(output).toContain('ticket 01: waiting on a human at review')
    expect(output).not.toContain('out-of-scope-write')
    expect(project.claude.started('build', '01')).toBe(1)
    const where = join(project.cwd, 'tmp/factory/worktrees/invoices-01')
    expect(readFileSync(join(where, 'setup.out'), 'utf8')).toBe('built\n')
    expect(readFileSync(join(where, '.gitignore'), 'utf8')).toBe('tmp/\n# set up\n')
    expect(readFileSync(join(where, 'src/invoice.ts'), 'utf8')).toBe('export {}\n')
  })
})
