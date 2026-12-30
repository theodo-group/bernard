import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it, type TestContext } from 'vitest'
import { listed } from '#cli/adapters/coder/list.ts'
import { coderRunHost } from '#cli/adapters/coder/run/host.ts'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { coderEnv, fakeCoder, remoteOf, workspace } from '#cli-test/helpers/fakes/coder.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

const RUNS = 'bernard/runs'

const overlay = (dir: string, telemetry: string) => ({
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'bernard', repo: '${remoteOf(dir)}', supervisor: 'none' }, telemetry: { type: '${telemetry}' } },
  defaultPipeline: 'main',
}
`,
  pipelines: `export default { pipelines: {
  main: {
    upstream: { start: 'plan', steps: { plan: { prompt: 'plan', onPass: 'tickets' }, tickets: { prompt: 'tickets', onPass: 'DELIVER' } } },
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', steps: { build: { prompt: 'build', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
})

// A `coder` in front of the fake one: as it is asked to stop a workspace, it keeps the end of the run the trace archived
// on the project's remote holds by then, in `archived-at-stop`.
const watchingCoder = (dir: string, origin: string) => `#!/bin/sh
if [ "$1" = stop ] && [ -e '${join(dir, 'refuse-stop')}' ]; then echo 'coder stop refused' >&2; exit 1; fi
if [ "$1" = stop ]; then
  trace=$(git -C '${origin}' ls-tree -r --name-only ${RUNS} 2>/dev/null | grep 'events.jsonl$' | head -1)
  if [ -n "$trace" ]; then git -C '${origin}' show "${RUNS}:$trace" | grep '"type":"run.end"'; else echo none; fi >> '${join(dir, 'archived-at-stop')}'
fi
exec '${join(dir, 'bin', 'coder')}' "$@"
`

interface OnCoder {
  project: CliProject
  dir: string
  env: Record<string, string>
}

function onCoder(
  { onTestFinished }: Pick<TestContext, 'onTestFinished'>,
  { telemetry = 'branch' }: { telemetry?: 'branch' | 'jsonl' } = {},
): OnCoder {
  const dir = fakeCoder()
  const work = workspace(dir, { name: 'invoices-plan', branch: 'feat/invoices' })
  onTestFinished(() => killRunServer(work))
  const project = cliProject(overlay(dir, telemetry), onTestFinished)
  const watching = join(dir, 'watching')
  mkdirSync(watching)
  writeFileSync(join(watching, 'coder'), watchingCoder(dir, join(project.root, 'origin.git')))
  chmodSync(join(watching, 'coder'), 0o755)
  return {
    project,
    dir,
    env: { PATH: `${watching}:${project.claude.bin}:${coderEnv(dir).PATH}`, FAKE_CODER_DIR: dir },
  }
}

const lines = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [])

const statuses = async (dir: string) =>
  Object.fromEntries([...(await listed(coderEnv(dir)))].map(([name, { status }]) => [name, status]))

describe('a run on Coder that ends undone', () => {
  it('stops its feature’s workspace once it has written its stall and archived it', async (context) => {
    const { project, dir, env } = onCoder(context)
    project.claude.block('plan')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground', '--checked'], env)

    expect(status, output).toBe(1)
    expect(lines(join(dir, 'stopped'))).toEqual(['invoices-plan'])
    expect(lines(join(dir, 'deleted'))).toEqual([])
    expect(await statuses(dir)).toEqual({ 'invoices-plan': 'stopped' })
    const [archived = ''] = lines(join(dir, 'archived-at-stop'))
    expect(parseTraceLine(archived)).toMatchObject({ type: 'run.end', status: 'stalled' })
  })

  it('stops its feature’s workspace once it has written its failure and archived it', async (context) => {
    const { project, dir, env } = onCoder(context)

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground', '--checked'], env)

    expect(status, output).toBe(1)
    expect(lines(join(dir, 'stopped'))).toEqual(['invoices-plan'])
    expect(await statuses(dir)).toEqual({ 'invoices-plan': 'stopped' })
    const [archived = ''] = lines(join(dir, 'archived-at-stop'))
    expect(parseTraceLine(archived)).toMatchObject({ type: 'run.end', status: 'failed' })
  })

  it('fails with its own failure, saying the stop failed too, when `coder stop` refuses', async (context) => {
    const { project, dir, env } = onCoder(context)
    writeFileSync(join(dir, 'refuse-stop'), '')

    const { status, output } = await project.bernard(['resume', 'invoices', '--foreground', '--checked'], env)

    expect(status, output).toBe(1)
    expect(output).toContain("stop of the feature's working copies failed")
    expect(lines(join(dir, 'stopped'))).toEqual([])
    expect(lines(join(dir, 'deleted'))).toEqual([])
    expect(await statuses(dir)).toEqual({ 'invoices-plan': 'running' })
  })

  it.for([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGTERM', code: 143 },
  ] as const)(
    'stops its feature’s workspace once it has archived its interruption by $signal',
    async ({ signal, code }, context) => {
      const { project, dir, env } = onCoder(context)
      project.claude.hang('plan')
      const run = project.start(['run', 'invoices', '--foreground', '--checked'], env)
      await run.reached(() => project.claude.started('plan') === 1, {
        what: 'the session of plan',
        signals: project.signals,
      })

      process.kill(run.child.pid ?? 0, signal)

      expect((await run.closed).code, run.output()).toBe(code)
      expect(lines(join(dir, 'stopped'))).toEqual(['invoices-plan'])
      expect(await statuses(dir)).toEqual({ 'invoices-plan': 'stopped' })
      const [archived = ''] = lines(join(dir, 'archived-at-stop'))
      expect(parseTraceLine(archived)).toMatchObject({ type: 'run.end', status: 'interrupted' })
    },
  )
})

describe('a run on Coder that ends undone with its trace not archived', () => {
  it('stops, never deletes, its feature’s workspace when the remote refuses the archive', async (context) => {
    const { project, dir, env } = onCoder(context)
    const hook = join(project.root, 'origin.git/hooks/pre-receive')
    writeFileSync(
      hook,
      `#!/bin/sh\nwhile read old new ref; do [ "$ref" = refs/heads/${RUNS} ] && exit 1; done\nexit 0\n`,
    )
    chmodSync(hook, 0o755)
    project.claude.block('plan')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground', '--checked'], env)

    expect(status, output).toBe(1)
    expect(output).toContain(`the run's trace is not archived on ${RUNS}`)
    expect(lines(join(dir, 'archived-at-stop'))).toEqual(['none'])
    expect(lines(join(dir, 'stopped'))).toEqual(['invoices-plan'])
    expect(lines(join(dir, 'deleted'))).toEqual([])
  })

  it('stops, never deletes, its feature’s workspace with the jsonl telemetry', async (context) => {
    const { project, dir, env } = onCoder(context, { telemetry: 'jsonl' })
    project.claude.block('plan')

    const { status, output } = await project.bernard(['run', 'invoices', '--foreground', '--checked'], env)

    expect(status, output).toBe(1)
    expect(lines(join(dir, 'stopped'))).toEqual(['invoices-plan'])
    expect(lines(join(dir, 'deleted'))).toEqual([])
  })
})

describe('the stopped workspace of a run that ended undone', () => {
  async function stalled(context: TestContext): Promise<OnCoder> {
    const on = onCoder(context)
    on.project.claude.block('plan')
    const { status, output } = await on.project.bernard(['run', 'invoices', '--foreground', '--checked'], on.env)
    expect(status, output).toBe(1)
    expect(await statuses(on.dir)).toEqual({ 'invoices-plan': 'stopped' })
    on.project.claude.unblock('plan')
    return on
  }

  it('is started again by `bernard resume`, which carries the run on in it', async (context) => {
    const { project, dir, env } = await stalled(context)
    project.claude.hang('tickets')
    const resumed = project.start(['resume', 'invoices', '--retry', '--foreground', '--checked'], env)

    await resumed.reached(() => project.claude.started('tickets') === 1, {
      what: 'the session of tickets',
      signals: project.signals,
    })

    expect(lines(join(dir, 'started'))).toEqual(['invoices-plan'])
    expect(project.claude.started('plan')).toBe(2)
  })

  it('is started again by an answer given in the viewer', async (context) => {
    const { project, dir } = await stalled(context)
    const bin = join(dir, 'workspaces/invoices-plan/work/.factory/node_modules/.bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'bernard'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const env = {
      ...coderEnv(dir),
      PATH: `${project.claude.bin}:${coderEnv(dir).PATH}`,
      HOME: project.root,
      CLAUDE_CODE_OAUTH_TOKEN: 'token',
    }
    const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
      cwd: project.cwd,
      env,
      adapterEnvs: [],
      createRunner: () => {
        throw new Error('the viewer starts no runner of its own')
      },
      createRecords: branchRecords,
      createTelemetry: createJsonlTelemetry,
      createRecordReads: branchRecordReads,
      createTracker: async () => undefined,
      findStranded: async () => [],
      createWorkspaceSlots,
      closing: new AbortController().signal,
      checkRunner: async () => {},
      createRunHost: (_, options) => coderRunHost({ template: 'bernard', repo: remoteOf(dir) }, options),
      log: () => {},
      warn: () => {},
      bernard: [],
      user: 'Alice',
      isRefusal: (error): error is Error => error instanceof Error,
    })

    const answered = await actions.resume({
      launch: 'l1',
      feature: FeatureName.parse('invoices'),
      event: { type: 'retry' },
    })

    expect(answered).toEqual({ started: 'invoices' })
    expect(lines(join(dir, 'started'))).toEqual(['invoices-plan'])
    expect(await statuses(dir)).toEqual({ 'invoices-plan': 'running' })
  })
})
