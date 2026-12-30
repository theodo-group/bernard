import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { waiting } from '@bernard/testing/waits'
import { createApi } from '@bernard/viewer/server/api'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claudeCodeCredentials } from '#cli/credentials/credentials.ts'
import { heldFeatures } from '#cli/processes/lock.ts'
import type { RecordsPort } from '#cli/records/port.ts'
import { type RunOptions, run } from '#cli/run/run.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { resume } from '#cli/session/resume.ts'
import { type ScratchProject, scratchProject } from '#cli-test/helpers/projects/scratch-project.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'

vi.mock('#cli/credentials/credentials.ts', async (importOriginal) => {
  const credentials = await importOriginal<typeof import('#cli/credentials/credentials.ts')>()
  return { ...credentials, claudeCodeCredentials: vi.fn(credentials.claudeCodeCredentials) }
})

const OVERLAY = {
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
  },
} }
`,
}

const FEATURE = FeatureName.parse('invoices')
const NEVER = () => new Promise<never>(() => {})

let project: ScratchProject | undefined
let viewer: Server | undefined

afterEach(() => {
  viewer?.closeAllConnections()
  viewer?.close()
  viewer = undefined
  project?.remove()
  project = undefined
})

const hangingRunner = (overrides: Partial<Runner>): Runner => ({
  prepare: NEVER,
  park: NEVER,
  run: NEVER,
  rejoin: NEVER,
  release: NEVER,
  releaseFeature: NEVER,
  parkFeature: NEVER,
  packFiles: NEVER,
  placeFile: NEVER,
  publishDocuments: NEVER,
  readyWorkingCopy: NEVER,
  stopAttached: NEVER,
  readTicketFile: NEVER,
  discard: NEVER,
  restartFeature: NEVER,
  featureSlug: NEVER,
  ...overrides,
})

const hangingRecords: RecordsPort = {
  append: NEVER,
  close: NEVER,
  read: NEVER,
  tickets: NEVER,
  features: NEVER,
  all: NEVER,
  readAttempt: NEVER,
  copyOf: async () => undefined,
  clear: NEVER,
  settled: NEVER,
}

function projectRunningOn(runner: Runner) {
  project = scratchProject(OVERLAY)
  const options: RunOptions = {
    cwd: project.cwd,
    feature: FEATURE,
    env: { HOME: project.root, CLAUDE_CODE_OAUTH_TOKEN: 'token' },
    adapterEnvs: [],
    createRunner: () => runner,
    createRecords: () => hangingRecords,
    createTelemetry: createJsonlTelemetry,
    findStranded: async () => [],
    createTracker: async () => undefined,
    log: vi.fn(),
    upstreamDone: false,
    checked: true,
    handoffs: false,
    yes: false,
    resumeFlags: [],
  }
  return options
}

async function listedByViewer(options: RunOptions) {
  if (viewer === undefined) {
    const middleware = createApi(jsonlTelemetry(join(options.cwd, 'tmp', 'factory', 'runs')), {
      actions: {
        pipelines: { names: [], defaultPipeline: '', generated: [] },
        run: NEVER,
        stop: NEVER,
        resume: NEVER,
        launches: () => [],
        dismiss: () => {},
        driven: async () => heldFeatures(options.cwd, join('tmp', 'factory')).map((held) => ({ ...held, inbox: true })),
      },
    })
    viewer = createServer((request, response) => middleware(request, response, () => response.end()))
    await new Promise<void>((resolve) => viewer?.listen(0, '127.0.0.1', resolve))
  }
  const address = viewer.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return (await fetch(`http://127.0.0.1:${port}/api/runs`)).json()
}

const WAITING = { type: 'environment', where: '262-plan', action: 'wait', waited: 1.5 } as const

const runsOf = (options: RunOptions) => jsonlTelemetry(join(options.cwd, 'tmp', 'factory', 'runs')).runs()

/** A double that never answers, and tells when it is called: what the run did before it is then over. */
function hanging() {
  const called = Promise.withResolvers<void>()
  return {
    call: () => {
      called.resolve()
      return NEVER()
    },
    reachedBy: (running: Promise<unknown>) =>
      waiting(
        () => 'the run to reach the double that hangs it',
        () =>
          Promise.race([
            called.promise,
            running.then(() => {
              throw new Error('the run ended before it reached the double that hangs it')
            }),
          ]),
      ),
  }
}

describe('a run listed as soon as it opens', () => {
  it('is listed by `bernard run` while the runner prepares', async () => {
    const prepare = hanging()
    const options = projectRunningOn(hangingRunner({ prepare: prepare.call }))

    await prepare.reachedBy(run({ ...options, fresh: false }))

    expect(await runsOf(options)).toEqual([
      expect.objectContaining({ feature: FEATURE, command: 'run', pid: process.pid }),
    ])
  })

  it('is listed by `bernard resume` while the records are read', async () => {
    const read = hanging()
    const options = projectRunningOn(hangingRunner({ prepare: () => Promise.resolve() }))

    await read.reachedBy(resume({ ...options, createRecords: () => ({ ...hangingRecords, read: read.call }) }))

    expect(await runsOf(options)).toEqual([
      expect.objectContaining({ feature: FEATURE, command: 'resume', pid: process.pid }),
    ])
  })

  it('is listed while the harness sets its credentials up', async () => {
    const credentials = hanging()
    const options = projectRunningOn(hangingRunner({ prepare: NEVER }))
    vi.mocked(claudeCodeCredentials).mockImplementationOnce(credentials.call)

    await credentials.reachedBy(run({ ...options, fresh: false }))

    expect(await runsOf(options)).toEqual([
      expect.objectContaining({ feature: FEATURE, command: 'run', pid: process.pid }),
    ])
  })

  it('is listed by the viewer’s server as preparing, under its feature, with its environment, while the runner prepares', async () => {
    const prepare = hanging()
    const options = projectRunningOn(hangingRunner({}))
    await prepare.reachedBy(
      run({
        ...options,
        fresh: false,
        createRunner: (_config, { context: runnerContext }) =>
          hangingRunner({
            prepare: () => {
              runnerContext.onEvent(WAITING)
              return prepare.call()
            },
          }),
      }),
    )

    expect(await listedByViewer(options)).toMatchObject([
      {
        feature: FEATURE,
        status: 'preparing',
        command: 'run',
        pid: process.pid,
        environment: { where: '262-plan', action: 'wait', waited: 1.5 },
      },
    ])
  })

  it('is listed by the viewer’s server as preparing while `bernard resume` reads the records', async () => {
    const read = hanging()
    const options = projectRunningOn(hangingRunner({}))
    await read.reachedBy(
      resume({
        ...options,
        createRecords: () => ({ ...hangingRecords, read: read.call }),
        createRunner: (_config, { context: runnerContext }) =>
          hangingRunner({
            prepare: () => {
              runnerContext.onEvent(WAITING)
              return Promise.resolve()
            },
          }),
      }),
    )

    expect(await listedByViewer(options)).toMatchObject([
      {
        feature: FEATURE,
        status: 'preparing',
        command: 'resume',
        pid: process.pid,
        environment: { where: '262-plan', action: 'wait', waited: 1.5 },
      },
    ])
  })

  it('is listed by the viewer’s server as preparing while the harness sets its credentials up', async () => {
    const credentials = hanging()
    const options = projectRunningOn(hangingRunner({}))
    vi.mocked(claudeCodeCredentials).mockImplementationOnce(credentials.call)
    await credentials.reachedBy(run({ ...options, fresh: false }))

    expect(await listedByViewer(options)).toMatchObject([
      { feature: FEATURE, status: 'preparing', command: 'run', pid: process.pid },
    ])
  })
})
