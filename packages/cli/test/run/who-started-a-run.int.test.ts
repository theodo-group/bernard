import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FeatureName } from '@bernard/contracts/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { heard } from '@bernard/testing/waits'
import { afterEach, beforeEach, describe, expect, it, type TestContext, vi } from 'vitest'
import { coderRunHost } from '#cli/adapters/coder/run/host.ts'
import { coderFeatureSlot } from '#cli/adapters/coder/workspace/feature-slot.ts'
import { startedByOf } from '#cli/author.ts'
import { runFeature } from '#cli/commands/feature/feature.ts'
import type { Cli } from '#cli/commands/line/cli.ts'
import { parseCommandLine } from '#cli/commands/line/command-line.ts'
import { fakeCoder, refusingCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { branchRecordReads } from '#cli-test/helpers/records/branch-records.ts'
import { changesIn, seen } from '#cli-test/helpers/runs/changes.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'

const BIN = fileURLToPath(new URL('../../../../dist/bin.mjs', import.meta.url))

const invoices = FeatureName.parse('invoices')

function identitiesIn(cwd: string): { command: string; startedBy?: string }[] {
  const runs = join(cwd, 'tmp/factory/runs')
  if (!existsSync(runs)) {
    return []
  }
  return readdirSync(runs)
    .filter((run) => existsSync(join(runs, run, 'run.json')))
    .map((run) => JSON.parse(readFileSync(join(runs, run, 'run.json'), 'utf8')))
}

async function identityIn(cwd: string, command: string) {
  const found = () => identitiesIn(cwd).find((identity) => identity.command === command)
  await heard(() => found() !== undefined, {
    what: () => `the run.json of a ${command} in ${cwd}`,
    subscribe: changesIn(join(cwd, 'tmp/factory/runs'), { deep: true }),
  })
  return found()
}

describe('who started a run', () => {
  let root = ''
  beforeEach(() => {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null')
    vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null')
    root = tempFolder('bernard-started-by-')
    git(root, 'init', '-q')
    git(root, 'config', 'user.name', 'workspace-bot')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  it('is the name handed to its run session, over the git identity of where it runs', async () => {
    expect(await startedByOf(root, { BERNARD_STARTED_BY: 'Alice', USER: 'alice' })).toBe('Alice')
  })

  it('is the git identity of where it runs when no name is handed to it', async () => {
    expect(await startedByOf(root, { USER: 'alice' })).toBe('workspace-bot')
  })

  it('is the git identity of where it runs when the name handed to it is empty', async () => {
    expect(await startedByOf(root, { BERNARD_STARTED_BY: '', USER: 'alice' })).toBe('workspace-bot')
  })

  it('is $USER where it runs with no git identity', async () => {
    git(root, 'config', '--unset', 'user.name')

    expect(await startedByOf(root, { USER: 'alice' })).toBe('alice')
  })

  it('is unknown where it runs with neither', async () => {
    git(root, 'config', '--unset', 'user.name')

    expect(await startedByOf(root, {})).toBe('unknown')
  })
})

const REFUSED_BY_ITS_RUNNER = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'bernard', repo: 'none' } },
}
`,
}

describe('the run.json of a run in the foreground', () => {
  it('names the git identity of the project when no name is handed to it', async ({ onTestFinished }) => {
    const project = cliProject(REFUSED_BY_ITS_RUNNER, onTestFinished)
    refusingCoder(project.claude.bin)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])

    expect(status, output).not.toBe(0)
    expect(identitiesIn(project.cwd)).toEqual([expect.objectContaining({ command: 'run', startedBy: 'Bernard' })])
  })

  it('names who the variable names', async ({ onTestFinished }) => {
    const project = cliProject(REFUSED_BY_ITS_RUNNER, onTestFinished)
    refusingCoder(project.claude.bin)

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground'], {
      BERNARD_STARTED_BY: 'Alice',
    })

    expect(status, output).not.toBe(0)
    expect(identitiesIn(project.cwd)).toEqual([expect.objectContaining({ command: 'run', startedBy: 'Alice' })])
  })
})

class Exited extends Error {}

function featureWorkspace(dir: string): string {
  const work = workspace(dir, { name: 'invoices-plan', branch: 'feat/invoices' })
  git(work, 'config', 'user.name', 'workspace-bot')
  mkdirSync(join(work, '.factory/node_modules/.bin'), { recursive: true })
  writeFileSync(join(work, '.factory/factory.config.ts'), REFUSED_BY_ITS_RUNNER.config)
  const bernard = join(work, '.factory/node_modules/.bin/bernard')
  const { PATH } = testEnv({ fakes: [refusingCoder(join(dir, 'workspace-bin'))] })
  writeFileSync(
    bernard,
    `#!/bin/bash\necho "$BERNARD_MAX_WORKSPACES" >> "$HOME/max-workspaces"\nexport PATH="${PATH}"\nexec "${process.execPath}" "${BIN}" "$@"\n`,
  )
  chmodSync(bernard, 0o755)
  return work
}

function typingMachine(dir: string): Cli {
  const project = scratchProject({
    config: REFUSED_BY_ITS_RUNNER.config.replace("repo: 'none'", `repo: '${remoteOf(dir)}', maxWorkspaces: 3`),
  })
  const unwired = () => {
    throw new Error('a run in its run session wires nothing else on the machine it is typed on')
  }
  return {
    values: parseCommandLine(['--checked']).values,
    cwd: project.cwd,
    cwdFlags: [],
    wiring: {
      createRunner: unwired,
      createRecords: unwired,
      createTelemetry: unwired,
      createRecordReads: branchRecordReads,
      checkRunner: async () => {},
      createRunHost: (_, options) => coderRunHost({ template: 'bernard', repo: remoteOf(dir) }, options),
      createFeatureSlot: (_, { feature, env }) => coderFeatureSlot({ env, template: 'bernard' }, { feature, limit: 6 }),
      findStranded: unwired,
      createTracker: async () => undefined,
      createForge: unwired,
      auditors: [],
      mirrorRuns: unwired,
      findRunArchive: unwired,
      adapterEnvs: [],
      isRefusal: (error): error is Error => error instanceof Error,
    },
  }
}

async function typed(cli: Cli, command: 'run' | 'resume'): Promise<string[]> {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Exited()
  })
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await expect(runFeature(cli, { command, given: invoices })).rejects.toThrow(Exited)
    return said.mock.calls.map((call) => String(call[0]))
  } finally {
    exit.mockRestore()
    said.mockRestore()
  }
}

describe('a run in its run session on Coder', () => {
  function onCoder({ onTestFinished }: Pick<TestContext, 'onTestFinished'>) {
    const dir = fakeCoder()
    const work = featureWorkspace(dir)
    const cli = typingMachine(dir)
    git(cli.cwd, 'config', 'user.name', 'Alice')
    vi.stubEnv('PATH', testEnv({ fakes: [join(dir, 'bin')] }).PATH)
    vi.stubEnv('FAKE_CODER_DIR', dir)
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'token')
    onTestFinished(() => {
      vi.unstubAllEnvs()
      killRunServer(work)
      rmSync(dir, { recursive: true, force: true })
      rmSync(join(cli.cwd, '..'), { recursive: true, force: true })
    })
    return { work, cli }
  }

  it('names who typed bernard run, not the git identity of the workspace, and who resumed it', async (context) => {
    const { work, cli } = onCoder(context)

    await typed(cli, 'run')
    const run = await identityIn(work, 'run')
    expect(run).toMatchObject({ feature: 'invoices', command: 'run', startedBy: 'Alice' })

    git(cli.cwd, 'config', 'user.name', 'Bob')
    const locks = join(work, 'tmp/factory/locks')
    await seen(locks, () => !existsSync(join(locks, 'invoices.lock')))
    await typed(cli, 'resume')
    const resumed = await identityIn(work, 'resume')
    expect(resumed).toMatchObject({ feature: 'invoices', command: 'resume', startedBy: 'Bob' })
  })

  it('hands the run the limit of workspaces of the config of the machine bernard run is typed on', async (context) => {
    const { work, cli } = onCoder(context)

    await typed(cli, 'run')
    const handed = await until(
      () =>
        existsSync(join(work, '..', 'max-workspaces'))
          ? readFileSync(join(work, '..', 'max-workspaces'), 'utf8')
          : undefined,
      'the limit handed to the run in the workspace',
    )

    expect(handed).toBe('3\n')
  })
})
