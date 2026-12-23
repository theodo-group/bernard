import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ActorRef } from '@bernard/contracts/actor-ref'
import { MaintenanceSchema } from '@bernard/contracts/config/maintenance'
import { BranchName, FeatureName } from '@bernard/contracts/ids'
import { HYGIENE_STEPS } from '@bernard/contracts/pipeline/core-pipelines'
import { recordLog } from '@bernard/orchestrator/record/layout'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, type TestContext } from 'vitest'
import { maintenanceScope } from '#cli/maintenance/scope.ts'
import type { RecordReads } from '#cli/records/port.ts'
import type { Scenario } from '#cli-test/helpers/fakes/forges.ts'
import { fakeSteps } from '#cli-test/helpers/fakes/steps.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { plain, recordsOf, type Script } from '#cli-test/helpers/records/merged-records.ts'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'

const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local' } },
}
`

type ScanOptions = { cwd?: string; readAttempt?: RecordReads['readAttempt'] }

const DAY = 24 * 60 * 60 * 1000

function maintainedProject(scenario: Scenario, onTestFinished: TestContext['onTestFinished']) {
  const project = cliProject({ config: CONFIG }, onTestFinished)
  return { ...project, gh: fakeSteps(project, scenario) }
}

function commitFiles(project: CliProject, files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(project.cwd, path)), { recursive: true })
    writeFileSync(join(project.cwd, path), content)
  }
  project.git('add', '-A')
  project.git('commit', '-q', '-m', 'files')
  project.git('push', '-q', 'origin', 'main')
}

function fakePnpm(project: CliProject, script: string) {
  writeFileSync(join(project.claude.bin, 'pnpm'), `#!/bin/sh\n${script}\n`)
  chmodSync(join(project.claude.bin, 'pnpm'), 0o755)
}

const maintain = (project: CliProject, feature: string) =>
  project.bernard(['run', feature, '--pipeline', 'maintenance', '--foreground', '--yes'])

function scopeOf(project: CliProject, feature: string) {
  project.git('fetch', '-q', 'origin', 'bernard/records')
  return JSON.parse(project.git('show', `FETCH_HEAD:docs/features/${feature}/.pipeline/feature/scope-1/handoff.json`))
}

const startOf = (project: CliProject, feature: string): string => {
  project.git('fetch', '-q', 'origin', 'bernard/records')
  const log = project.git('show', `FETCH_HEAD:docs/features/${feature}/.pipeline/feature/log.jsonl`)
  return JSON.parse(log.split('\n')[0] ?? '').at
}

describe.concurrent('the maintenance pipeline', { timeout: 300_000 }, () => {
  it('ends a day with nothing to do with no ticket and no pull request', async ({ onTestFinished }) => {
    const project = maintainedProject({}, onTestFinished)
    project.claude.answerTickets()

    const { status, output } = await maintain(project, 'maintenance-2026-12-16')

    expect(status, output).toBe(0)
    expect(project.claude.sessions()).toEqual(['app-hygiene -', 'test-hygiene -', 'tickets -', 'report -'])
    expect(project.gh().some((call) => call.includes('create'))).toBe(false)
    expect(project.git('ls-remote', '--heads', 'origin', 'feat/maintenance-2026-12-16')).not.toBe('')
  })

  it('runs each ticket through its graph, and leaves its pull request open on the base branch, and opens none for the feature', async ({
    onTestFinished,
  }) => {
    const project = maintainedProject({}, onTestFinished)
    project.claude.answerTickets({ id: '01', graph: 'vulnerabilities' }, { id: '02', graph: 'test-hygiene' })
    project.claude.write('upgrade-dependencies', { path: 'fix.txt', content: 'fixed\n' })
    project.claude.commit('upgrade-dependencies')
    project.claude.write('improve-tests', { path: 'fix.test.txt', content: 'fixed\n' })
    project.claude.commit('improve-tests')

    const { status, output } = await maintain(project, 'maintenance-2026-12-16')

    expect(status, output).toBe(0)
    const created = project.gh().filter((call) => call[1] === 'pr' && call[2] === 'create')
    expect(created.map((call) => [call[call.indexOf('--base') + 1], call[call.indexOf('--head') + 1]]).sort()).toEqual([
      ['main', 'ticket/maintenance-2026-12-16-01'],
      ['main', 'ticket/maintenance-2026-12-16-02'],
    ])
    expect(project.claude.sessions()).toEqual(expect.arrayContaining(['upgrade-dependencies 01', 'improve-tests 02']))
    expect(project.git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0]).toBe(project.git('rev-parse', 'main'))
  })

  it('restores what a ticket writes in the overlay', async ({ onTestFinished }) => {
    const project = maintainedProject({}, onTestFinished)
    project.claude.answerTickets({ id: '01', graph: 'app-hygiene' })
    project.claude.write('improve-app', { path: '.factory/slots/checks.command.md', content: 'true\n' })

    const { status, output } = await maintain(project, 'maintenance-2026-12-16')

    expect(status, output).toBe(1)
    expect(output).toContain('.factory/slots/checks.command.md')
    const worktree = join(project.cwd, 'tmp/factory/worktrees/maintenance-2026-12-16-01')
    expect(existsSync(join(worktree, '.factory/factory.config.ts'))).toBe(true)
    expect(existsSync(join(worktree, '.factory/slots/checks.command.md'))).toBe(false)
    expect(project.gh().some((call) => call.includes('create'))).toBe(false)
  })

  it('looks at the last 7 days on a first run, then from the start of the last run whose scan passed', async ({
    onTestFinished,
  }) => {
    const thread = { path: 'src/api.ts', line: 3, comments: ['Validate the amount.'] }
    const mergedAt = new Date(Date.now() - DAY).toISOString()
    const project = maintainedProject({ merged: [{ id: 8, mergedAt, threads: [thread] }] }, onTestFinished)
    commitFiles(project, { 'src/api.ts': 'export {}\n' })
    project.claude.answerTickets()

    await maintain(project, 'maintenance-2026-12-14')
    const first = scopeOf(project, 'maintenance-2026-12-14')
    const lookback = Date.parse(startOf(project, 'maintenance-2026-12-14')) - Date.parse(first.since)
    expect(Math.round(lookback / DAY)).toBe(7)
    expect(first.reviewThreads).toEqual([{ pullRequest: 'https://github.test/o/r/pull/8', ...thread }])

    project.claude.block('tickets')
    const stalled = await maintain(project, 'maintenance-2026-12-15')
    expect(stalled.status, stalled.output).toBe(1)
    project.claude.unblock('tickets')

    await maintain(project, 'maintenance-2026-12-16')
    const third = scopeOf(project, 'maintenance-2026-12-16')
    expect(third.since).toBe(startOf(project, 'maintenance-2026-12-14'))
    expect(third.reviewThreads).toEqual([])
  })

  it('gives each hygiene step the files it left unread in the last scan', async ({ onTestFinished }) => {
    const project = maintainedProject({}, onTestFinished)
    project.claude.answerTickets()
    commitFiles(project, {
      'src/large.ts': 'one\ntwo\n',
      'src/small.ts': 'one\n',
      'src/large.test.ts': 'one\ntwo\n',
      'src/small.test.ts': 'one\n',
    })
    const handoff = { summary: 'Read.', findings: [] }
    project.claude.handOff('app-hygiene', { ...handoff, read: ['src/large.ts'], skipped: [] })
    project.claude.handOff('test-hygiene', { ...handoff, read: [], skipped: ['src/large.*'] })

    await maintain(project, 'maintenance-2026-12-15')
    await maintain(project, 'maintenance-2026-12-16')

    expect(scopeOf(project, 'maintenance-2026-12-16').files).toEqual({
      app: [{ path: 'src/small.ts', changedLines: 1 }],
      tests: [{ path: 'src/small.test.ts', changedLines: 1 }],
    })
  })
})

describe('bernard maintenance scope', () => {
  const runScope = async (scenario: Scenario, onTestFinished: TestContext['onTestFinished']) => {
    const project = maintainedProject(scenario, onTestFinished)
    const dir = join(project.root, 'step')
    mkdirSync(dir)
    const request = {
      feature: 'maintenance-2026-12-16',
      step: 'scope',
      attempt: 1,
      branch: 'main',
      baseBranch: 'main',
      command: 'bernard maintenance scope',
      timeout: 60_000,
    }
    writeFileSync(join(dir, 'request.json'), JSON.stringify(request))
    const run = () =>
      project.bernard(['maintenance', 'scope'], {
        BERNARD_REQUEST: join(dir, 'request.json'),
        BERNARD_HANDOFF_DIR: dir,
      })
    return { project, run, answer: () => JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) }
  }

  it('compares with the last commit of the base branch before the lookback', async ({ onTestFinished }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)
    const old = new Date(Date.now() - 10 * DAY).toISOString()
    const amend = ['git', 'commit', '-q', '--amend', '--no-edit', '--date', old]
    execFileSync('env', [`GIT_COMMITTER_DATE=${old}`, ...amend], { cwd: project.cwd })
    const before = project.git('rev-parse', 'HEAD')
    project.git('commit', '-q', '--allow-empty', '-m', 'today')

    const { status, output } = await run()

    expect(status, output).toBe(0)
    expect(answer().handoff.from).toBe(before)
  })

  it('compares with the empty tree in a project younger than the lookback', async ({ onTestFinished }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)

    await run()

    const changed = project.git('diff', '--name-only', answer().handoff.from, 'HEAD').split('\n')
    expect(changed).toEqual(['.factory/factory.config.ts', '.gitignore'])
  })

  it('sorts the changed files into app and tests, the most changed first, and leaves the factory out', async ({
    onTestFinished,
  }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)
    commitFiles(project, {
      'src/small.ts': 'one\n',
      'src/large.ts': 'one\ntwo\n',
      'src/large.test.ts': 'one\n',
      'README.md': 'one\n',
      '.claude/skills/implement/run.mjs': 'one\n',
    })

    await run()

    const { files, counts } = answer().handoff
    expect(files).toEqual({
      app: [
        { path: 'src/large.ts', changedLines: 2 },
        { path: 'src/small.ts', changedLines: 1 },
      ],
      tests: [{ path: 'src/large.test.ts', changedLines: 1 }],
    })
    expect(counts).toEqual({ vulnerabilities: 0, reviewThreads: 0, appFiles: 2, testFiles: 1 })
  })

  it('leaves out the threads on a file that is gone', async ({ onTestFinished }) => {
    const threads = [
      { path: 'src/gone.ts', comments: ['Rename it.'] },
      { path: 'src/api.ts', comments: ['Document it.'] },
    ]
    const mergedAt = new Date().toISOString()
    const { project, run, answer } = await runScope({ merged: [{ id: 8, mergedAt, threads }] }, onTestFinished)
    commitFiles(project, { 'src/api.ts': 'export {}\n' })

    await run()

    expect(answer().handoff.reviewThreads).toEqual([expect.objectContaining({ comments: ['Document it.'] })])
  })

  it('audits each lockfile', async ({ onTestFinished }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)
    const advisory = {
      module_name: 'lodash',
      severity: 'high',
      title: 'Command Injection in lodash',
      url: 'https://advisories.test/1',
      patched_versions: '>=4.17.21',
      findings: [{ paths: ['.>lodash'] }],
    }
    fakePnpm(project, `echo '${JSON.stringify({ advisories: { 1: advisory } })}'; exit 1`)
    commitFiles(project, { 'pnpm-lock.yaml': '', 'api/pnpm-lock.yaml': '', '.factory/pnpm-lock.yaml': '' })

    await run()

    const { toFix, notAudited } = answer().handoff.vulnerabilities
    expect(toFix.map(({ lockfile }: { lockfile: string }) => lockfile)).toEqual([
      'api/pnpm-lock.yaml',
      'pnpm-lock.yaml',
    ])
    expect(notAudited).toEqual([])
  })

  it('says what it could not audit, and goes on', async ({ onTestFinished }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)
    fakePnpm(project, 'echo "registry out of reach" >&2; exit 1')
    commitFiles(project, { 'pnpm-lock.yaml': '' })

    const { status, output } = await run()

    expect(status, output).toBe(0)
    expect(output).toContain('warning: did not audit pnpm-lock.yaml')
    expect(answer().handoff.vulnerabilities.notAudited).toEqual([
      { what: 'pnpm-lock.yaml', reason: expect.stringContaining('registry out of reach') },
    ])
  })

  it('names the records that do not parse, and goes on', async ({ onTestFinished }) => {
    const { project, run, answer } = await runScope({}, onTestFinished)
    const log = 'docs/features/maintenance-2026-12-15/.pipeline/feature/log.jsonl'
    commitRecordsOnRemote(project.cwd, { files: { [log]: '{"kind":"start"\n' }, message: 'a broken record' })

    const { status, output } = await run()

    expect(status, output).toBe(0)
    expect(output).toContain('warning: skipped the record of maintenance-2026-12-15, which does not parse')
    expect(answer().handoff).toHaveProperty('since')
  })

  it('is blocked when the forge cannot be read', async ({ onTestFinished }) => {
    const mergedAt = new Date().toISOString()
    const { run, answer } = await runScope({ merged: [{ id: 8, mergedAt }], fail: { threads: true } }, onTestFinished)

    const { status, output } = await run()

    expect(status, output).toBe(75)
    expect(answer().error).toContain('the forge could not list the unresolved review threads')
  })
})

describe('the lookback of the maintenance', () => {
  const maintained = {
    ...plain,
    upstream: aPipeline({ upstream: aLinearUpstream('scope', ...HYGIENE_STEPS) }).upstream,
  }
  const unread = ['src/gone.ts', 'packages/cli/src/bin.ts'].map((path) => ({ path, changedLines: 1 }))
  const handoffs: Record<string, unknown> = {
    scope: { files: { app: unread, tests: [] } },
    'app-hygiene': { summary: 'Read none.', read: [], skipped: [], findings: [] },
    'test-hygiene': { summary: 'Read none.', read: [], skipped: [], findings: [] },
  }
  const now = new Date('2026-12-16T03:00:00.000Z')
  const recordOf = async (name: string, script: Pick<Script, 'name' | 'at'>) => {
    const feature = FeatureName.parse(name)
    const logs = await recordsOf(feature, { pipeline: maintained, ...script })
    return { feature, record: logs.get(recordLog('docs/features', new ActorRef(feature))) ?? '' }
  }
  const scan = (
    features: { feature: FeatureName; record: string }[],
    { cwd = process.cwd(), readAttempt = async (_, { step }) => JSON.stringify(handoffs[step]) }: ScanOptions = {},
  ) =>
    maintenanceScope({
      cwd,
      feature: FeatureName.parse('maintenance-2026-12-16'),
      base: BranchName.parse('main'),
      records: { all: async () => features, readAttempt },
      forge: { unresolvedThreads: async () => [] },
      auditors: [],
      maintenance: MaintenanceSchema.parse(undefined),
      protectedFiles: [],
      env: {},
      now,
    })
  const monday = () => recordOf('maintenance-2026-12-14', { name: 'maintenance', at: '2026-12-14T03:00:00.000Z' })

  it('starts at the last maintenance, not at a newer feature of another pipeline', async () => {
    const invoices = await recordOf('invoices', { name: 'default', at: '2026-12-15T09:00:00.000Z' })
    const { scope, skipped } = await scan([await monday(), invoices])
    expect(scope.since).toBe('2026-12-14T03:00:00.000Z')
    expect(skipped).toEqual([])
  })

  it('skips a record that does not parse, and says which one and why', async () => {
    const broken = { feature: FeatureName.parse('maintenance-2026-12-15'), record: '{"kind":"start"' }
    const { scope, skipped } = await scan([await monday(), broken])
    expect(scope.since).toBe('2026-12-14T03:00:00.000Z')
    expect(skipped).toEqual([{ feature: broken.feature, reason: expect.stringContaining('is not JSON') }])
  })

  it('looks back further when the hygiene of the last scan did not run', async () => {
    const skimmed = FeatureName.parse('maintenance-2026-12-15')
    const logs = await recordsOf(skimmed, { pipeline: plain, name: 'maintenance', at: '2026-12-15T03:00:00.000Z' })
    const record = logs.get(recordLog('docs/features', new ActorRef(skimmed))) ?? ''
    const { scope } = await scan([await monday(), { feature: skimmed, record }])
    expect(scope.since).toBe('2026-12-14T03:00:00.000Z')
  })

  it('brings an unread file back first, and leaves out one that is gone', async () => {
    const { scope } = await scan([await monday()])
    expect(scope.files.app[0]?.path).toBe('packages/cli/src/bin.ts')
    expect(scope.files.app.map(({ path }) => path)).not.toContain('src/gone.ts')
  })

  it('looks back further when a handoff of the last scan does not parse, and says which one', async () => {
    const tuesday = await recordOf('maintenance-2026-12-15', { name: 'maintenance', at: '2026-12-15T03:00:00.000Z' })
    const { scope, skipped } = await scan([await monday(), tuesday], {
      readAttempt: async ({ feature }, { step }) =>
        feature === tuesday.feature ? '{}' : JSON.stringify(handoffs[step]),
    })
    expect(scope.since).toBe('2026-12-14T03:00:00.000Z')
    expect(skipped).toEqual([{ feature: tuesday.feature, reason: expect.stringContaining('does not parse') }])
  })

  it('fails on a record that parses and contradicts itself', async () => {
    const { feature, record } = await monday()
    const untold = record.replace('"tickets":[', '"unknown":[')
    await expect(scan([{ feature, record: untold }])).rejects.toThrow('a passed tickets step without tickets')
  })

  it('fails when git cannot read the history', async () => {
    const outside = tempFolder('factory-maintenance-')
    await expect(scan([], { cwd: outside })).rejects.toThrow('git rev-list failed')
  })
})
