import { type ChildProcess, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import type { Launch } from '@bernard/viewer/shared/actions'
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest'
import { DOCS_DIR } from '#cli/package.ts'
import { view } from '#cli/viewer/view.ts'
import { LONGER_THAN_A_TEST_MS } from '#cli-test/helpers/machine/processes.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost, killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { actionsOn } from '#cli-test/helpers/runs/viewer-actions.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

const SCRATCH = 'tmp/factory'

const LIMITED_TO_2 = {
  config: `export default {
  harness: 'claude-code',
  project: { name: 'Acme' },
  adapters: { forge: { type: 'github' }, runner: { type: 'local', maxWorkspaces: 2 } },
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
}

const invoices = FeatureName.parse('invoices')
const orders = FeatureName.parse('orders')

function limited({ onTestFinished }: Pick<TestContext, 'onTestFinished'>) {
  const project = cliProject(LIMITED_TO_2, onTestFinished)
  onTestFinished(() => killRunServer(project.cwd))
  const started = join(project.root, 'started.txt')
  const bernard = join(project.root, 'bernard.sh')
  writeFileSync(bernard, `#!/bin/sh\necho "$@" >> '${started}'\n`)
  chmodSync(bernard, 0o755)
  const sessions = () =>
    readFileSync(started, { encoding: 'utf8', flag: 'a+' })
      .split('\n')
      .filter((line) => line !== '')
  return { project, bernard, sessions }
}

const claimOf = (project: CliProject, name: string) => join(project.cwd, SCRATCH, 'slots', `${name}.lock`)

function heldByAnother(project: CliProject, { onTestFinished }: Pick<TestContext, 'onTestFinished'>): ChildProcess {
  const holder = spawn('sleep', [String(LONGER_THAN_A_TEST_MS / 1_000)], { stdio: 'ignore' })
  onTestFinished(() => {
    holder.kill('SIGKILL')
  })
  mkdirSync(join(project.cwd, SCRATCH, 'slots'), { recursive: true })
  writeFileSync(
    claimOf(project, 'feature.orders'),
    JSON.stringify({ pid: holder.pid, since: new Date().toISOString() }),
  )
  return holder
}

async function freed(holder: ChildProcess): Promise<void> {
  const exited = new Promise((resolve) => holder.once('exit', resolve))
  holder.kill()
  await exited
}

describe.concurrent('a launch from the viewer', () => {
  it('appears queued at its place while no feature slot is free, then starts once one frees', async (context) => {
    const { project, bernard, sessions } = limited(context)
    const holder = heldByAnother(project, context)
    const actions = await actionsOn(project, { bernard: [bernard], env: project.env })

    const result = actions.run({ launch: 'queued', feature: invoices, fresh: false })
    await context.expect.poll(() => actions.launches([])).toMatchObject([{ state: 'queued' }])
    const whileQueued = { launches: actions.launches([]), sessions: sessions() }
    await freed(holder)

    expect(await result).toEqual({ started: 'invoices' })
    expect(whileQueued.launches).toEqual([
      expect.objectContaining({
        id: 'queued',
        command: 'run',
        feature: 'invoices',
        state: 'queued',
        place: { place: 1, of: 1 },
        at: { checking: expect.any(String), queued: expect.any(String) },
      }),
    ])
    expect(whileQueued.sessions).toEqual([])
    expect(sessions()).toEqual([expect.stringMatching(/^run invoices /)])
    expect(actions.launches([])).toEqual([
      expect.objectContaining({
        id: 'queued',
        at: expect.objectContaining({ queued: expect.any(String), spawning: expect.any(String) }),
      }),
    ])
  })

  it('leaves the queue for the preparation of its run host once it took the feature slot', async (context) => {
    const { project, bernard } = limited(context)
    const holder = heldByAnother(project, context)
    const prepared = Promise.withResolvers<void>()
    const actions = await actionsOn(project, {
      bernard: [bernard],
      env: project.env,
      createRunHost: async (_, options) => {
        await prepared.promise
        return checkoutHost(project.cwd, { bernard: options.bernard, env: options.env })
      },
    })

    const result = actions.run({ launch: 'queued', feature: invoices, fresh: false })
    await context.expect.poll(() => actions.launches([])).toMatchObject([{ state: 'queued' }])
    await freed(holder)
    await context.expect.poll(() => actions.launches([])).toMatchObject([{ state: 'hosting' }])
    const [hosting] = actions.launches([])
    prepared.resolve()

    expect(await result).toEqual({ started: 'invoices' })
    expect(hosting?.at).toEqual({
      checking: expect.any(String),
      queued: expect.any(String),
      hosting: expect.any(String),
    })
    expect(hosting?.place).toBeUndefined()
  })

  it('is dropped, named and gives its slot back when the viewer closes while its run host is prepared', async (context) => {
    const { project, bernard, sessions } = limited(context)
    const closing = new AbortController()
    const warned: string[] = []
    const preparing = Promise.withResolvers<void>()
    const prepared = Promise.withResolvers<void>()
    const actions = await actionsOn(project, {
      bernard: [bernard],
      env: project.env,
      closing: closing.signal,
      warn: (line) => warned.push(line),
      createRunHost: async (_, options) => {
        preparing.resolve()
        await prepared.promise
        return checkoutHost(project.cwd, { bernard: options.bernard, env: options.env })
      },
    })

    const result = actions.run({ launch: 'closed', feature: invoices, fresh: false })
    await preparing.promise
    const claimed = existsSync(claimOf(project, 'feature.invoices'))
    closing.abort()
    prepared.resolve()

    expect(await result).toEqual({ refused: 'launch dropped: not started', why: 'refused' })
    expect(warned).toEqual(['feature invoices: launch dropped: not started'])
    expect(sessions()).toEqual([])
    expect(claimed).toBe(true)
    expect(existsSync(claimOf(project, 'feature.invoices'))).toBe(false)
  })

  it('goes on, never named as dropped, when the viewer closes while its process starts', async (context) => {
    const { project, bernard, sessions } = limited(context)
    const closing = new AbortController()
    const warned: string[] = []
    const actions = await actionsOn(project, {
      bernard: [bernard],
      env: project.env,
      closing: closing.signal,
      warn: (line) => warned.push(line),
      createRunHost: async (_, options) => {
        const host = checkoutHost(project.cwd, { bernard: options.bernard, env: options.env })
        return {
          ...host,
          startRun: (...given) => {
            closing.abort()
            return host.startRun(...given)
          },
        }
      },
    })

    const result = await actions.run({ launch: 'spawning', feature: invoices, fresh: false })

    expect(result).toEqual({ started: 'invoices' })
    expect(warned).toEqual([])
    expect(sessions()).toEqual([expect.stringMatching(/^run invoices /)])
  })

  it('answers that the launch was dropped, warns of it and starts nothing when the viewer closes while it is queued', async (context) => {
    const { project, bernard, sessions } = limited(context)
    heldByAnother(project, context)
    const closing = new AbortController()
    const warned: string[] = []
    const actions = await actionsOn(project, {
      bernard: [bernard],
      env: project.env,
      closing: closing.signal,
      warn: (line) => warned.push(line),
    })

    const result = actions.run({ launch: 'queued', feature: invoices, fresh: false })
    await context.expect.poll(() => actions.launches([])).toMatchObject([{ state: 'queued' }])
    closing.abort()

    expect(await result).toEqual({ refused: 'launch dropped: not started', why: 'refused' })
    expect(warned).toEqual(['feature invoices: launch dropped: not started'])
    expect(sessions()).toEqual([])
    expect(actions.launches([])).toEqual([])
  })

  it('of a recorded feature is refused at once while no feature slot is free, never queued', async (context) => {
    const { project, bernard, sessions } = limited(context)
    await project.bernard(['run', 'invoices', '--foreground'])
    heldByAnother(project, context)
    const actions = await actionsOn(project, { bernard: [bernard], env: project.env })

    const refused = await actions.run({ launch: 'recorded', feature: invoices, fresh: false })

    expect(refused).toEqual({
      refused: 'feature invoices has a record: resume it, or start it again from scratch',
      why: 'recorded',
    })
    expect(sessions()).toEqual([])
    expect(actions.launches([])).toEqual([])
  })

  it('of a feature whose record does not parse is refused at once while no feature slot is free', async (context) => {
    const { project, bernard, sessions } = limited(context)
    commitRecordsOnRemote(project.cwd, {
      files: { 'docs/features/invoices/.pipeline/feature/log.jsonl': '{}\n' },
      message: 'a record that does not parse',
    })
    heldByAnother(project, context)
    const actions = await actionsOn(project, { bernard: [bernard], env: project.env })

    const failed = await actions.run({ launch: 'unreadable', feature: invoices, fresh: false })

    expect(failed).toEqual({ refused: expect.stringContaining('does not parse'), why: 'refused' })
    expect(sessions()).toEqual([])
    expect(actions.launches([])).toEqual([])
  })

  it('starts at once with a free feature slot, never queued', async (context) => {
    const { project, bernard, sessions } = limited(context)
    const actions = await actionsOn(project, { bernard: [bernard], env: project.env })

    const result = await actions.run({ launch: 'free', feature: invoices, fresh: false })

    expect(result).toEqual({ started: 'invoices' })
    expect(sessions()).toEqual([expect.stringMatching(/^run invoices /)])
    const [launch] = actions.launches([])
    expect(launch).toMatchObject({ id: 'free', at: { spawning: expect.any(String) } })
    expect(launch?.place).toBeUndefined()
    expect(launch?.at.queued).toBeUndefined()
  })
})

async function freePort(): Promise<number> {
  const free = createServer()
  await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve))
  const address = free.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => free.close(resolve))
  return port
}

const queuedRun = (url: string) =>
  fetch(`${url}/api/run`, {
    method: 'POST',
    headers: { origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ launch: 'queued', feature: 'invoices', fresh: false }),
  }).catch(() => 'closed')

async function launchesOn(url: string): Promise<Launch[]> {
  return (await fetch(`${url}/api/launches`)).json()
}

async function served(
  project: CliProject,
  { bernard, onTestFinished }: { bernard: string } & Pick<TestContext, 'onTestFinished'>,
) {
  const built = join(project.root, 'built')
  for (const dir of ['viewer', 'docs']) {
    mkdirSync(join(built, dir), { recursive: true })
    writeFileSync(join(built, dir, 'index.html'), '<html></html>')
  }
  const warned: string[] = []
  const viewer = await view({
    cwd: project.cwd,
    port: await freePort(),
    dist: join(built, 'viewer'),
    viewerBuild: { from: 'package' },
    docs: join(built, 'docs'),
    env: project.env,
    adapterEnvs: [],
    createRunner: () => {
      throw new Error('the viewer starts no runner of its own')
    },
    createRecords: branchRecords,
    createRecordReads: branchRecordReads,
    createTelemetry: createJsonlTelemetry,
    createTracker: async () => undefined,
    findStranded: async () => [],
    createWorkspaceSlots,
    checkRunner: async () => {},
    mirrorRuns: () => undefined,
    findRunArchive: () => undefined,
    createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
    prompt: undefined,
    log: () => {},
    warn: (line) => warned.push(line),
    bernard: [bernard],
    isRefusal: (error) => error instanceof Error,
  })
  onTestFinished(viewer.close)
  return { ...viewer, warned }
}

describe('closing the viewer', () => {
  const docsPage = join(DOCS_DIR, 'index.html')
  const stubbed = !existsSync(docsPage)
  beforeAll(() => {
    if (stubbed) {
      mkdirSync(DOCS_DIR, { recursive: true })
      writeFileSync(docsPage, '<html></html>')
    }
  })
  afterAll(() => {
    if (stubbed) {
      rmSync(DOCS_DIR, { recursive: true, force: true })
    }
  })

  it('drops the launch queued for a feature slot, says so, and starts nothing once the slot frees', async (context) => {
    const { project, bernard, sessions } = limited(context)
    const holder = heldByAnother(project, context)
    const viewer = await served(project, { bernard, onTestFinished: context.onTestFinished })

    const answer = queuedRun(viewer.url)
    await expect.poll(() => launchesOn(viewer.url)).toMatchObject([{ state: 'queued' }])
    viewer.close()
    await answer
    await freed(holder)
    // WARNING: a launch queues behind the ones before it: this one would start only once the dropped one had, were it still queued.
    const actions = await actionsOn(project, { bernard: [bernard], env: project.env })
    const next = await actions.run({ launch: 'next', feature: orders, fresh: false })

    expect(viewer.warned).toEqual(['feature invoices: launch dropped: not started'])
    expect(next).toEqual({ started: 'orders' })
    expect(sessions()).toEqual([expect.stringMatching(/^run orders /)])
    expect(existsSync(claimOf(project, 'feature.invoices'))).toBe(false)
  })

  it.for([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGHUP', code: 129 },
  ] as const)(
    'by $signal ends `bernard view` with $code, dropping the launch queued for a feature slot and saying so',
    async ({ signal, code }, context) => {
      const { project } = limited(context)
      heldByAnother(project, context)
      const port = await freePort()
      const url = `http://127.0.0.1:${port}`
      const viewer = project.start(['view', '--port', String(port)])
      await viewer.reached(() => viewer.output().includes("Bernard's viewer on"), { what: 'the viewer', signals: [] })

      const answer = queuedRun(url)
      await expect.poll(() => launchesOn(url)).toMatchObject([{ state: 'queued' }])
      process.kill(viewer.child.pid ?? 0, signal)
      const closed = await viewer.closed
      await answer

      expect(closed.code, viewer.output()).toBe(code)
      expect(viewer.output()).toContain('✗ feature invoices: launch dropped: not started\n')
    },
  )
})
