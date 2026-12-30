import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { createApi } from '@bernard/viewer/server/api'
import { describe, expect, it, type TestContext } from 'vitest'
import { loadConfig } from '#cli/config.ts'
import { viewerActions } from '#cli/viewer/actions.ts'
import { type CliProject, cliProject } from '#cli-test/helpers/projects/cli-project.ts'
import { branchRecordReads, branchRecords } from '#cli-test/helpers/records/branch-records.ts'
import { createJsonlTelemetry } from '#cli-test/helpers/records/telemetry.ts'
import { checkoutHost, killRunServer } from '#cli-test/helpers/runs/run-sessions.ts'
import { createWorkspaceSlots } from '#cli-test/helpers/runs/workspace-slots.ts'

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
    downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } }, delivery: { graphs: { ticket: { start: 'build', maxFailures: 0, steps: { build: { prompt: 'build', onPass: 'review' }, review: { gate: true, onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } } } } },
  },
} }
`,
}

const WORKFLOW = '.github/workflows/x.yml'
const EMPTY_LAUNCH = '29991231-000000'

async function stalledOnARetry(context: TestContext): Promise<CliProject> {
  const project = cliProject(CONFIG, context.onTestFinished)
  project.claude.answerTickets({ id: '01' })
  project.claude.write('build', { path: WORKFLOW, content: 'name: ci\n' })
  project.claude.write('build', { path: 'src/app.ts', content: 'export {}\n' })
  const { status, output } = await project.bernard(['run', 'invoices', '--foreground'])
  expect(status, output).toBe(1)
  expect(output).toContain('ticket 01  build waiting for a retry: wrote outside its write scope')
  return project
}

function emptyLaunchAfter(runs: string) {
  const [stalled = ''] = readdirSync(runs)
  const identity = JSON.parse(readFileSync(join(runs, stalled, 'run.json'), 'utf8'))
  mkdirSync(join(runs, EMPTY_LAUNCH))
  writeFileSync(
    join(runs, EMPTY_LAUNCH, 'run.json'),
    JSON.stringify({ ...identity, command: 'resume', startedAt: '2999-12-31T00:00:00.000Z' }),
  )
  const later = new Date('2999-12-31T00:00:00.000Z')
  utimesSync(join(runs, EMPTY_LAUNCH), later, later)
}

async function viewerOn(
  project: CliProject,
  context: TestContext,
): Promise<{ resume: (body: object) => Promise<[number, unknown]>; checks: () => number }> {
  context.onTestFinished(() => killRunServer(project.cwd))
  let checks = 0
  const bernard = join(project.root, 'bernard.sh')
  writeFileSync(bernard, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const actions = viewerActions(await loadConfig(join(project.cwd, '.factory')), {
    cwd: project.cwd,
    env: project.env,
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
    checkRunner: async () => {
      checks += 1
    },
    createRunHost: async (_, options) => checkoutHost(project.cwd, { bernard: options.bernard, env: options.env }),
    log: () => {},
    warn: () => {},
    bernard: [bernard],
    user: 'Alice',
    isRefusal: (error): error is Error => error instanceof Error,
  })
  const middleware = createApi(jsonlTelemetry(join(project.cwd, 'tmp/factory/runs')), { actions })
  const server: Server = createServer((request, response) => middleware(request, response, () => response.end()))
  context.onTestFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const url = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
  let launch = 0
  const resume = async (body: object): Promise<[number, unknown]> => {
    launch += 1
    const response = await fetch(`${url}/api/resume`, {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ launch: `l${launch}`, feature: 'invoices', ticket: '01', ...body }),
    })
    return [response.status, await response.json()]
  }
  return { resume, checks: () => checks }
}

describe('the viewer checking an answer against the records, when the newest run is a launch that ended empty', () => {
  it('takes the retry and the allowance the records wait for, and refuses an approval, naming what fits', async (context) => {
    const project = await stalledOnARetry(context)
    emptyLaunchAfter(join(project.cwd, 'tmp/factory/runs'))
    const { resume, checks } = await viewerOn(project, context)

    expect(await resume({ event: { type: 'retry' } })).toEqual([202, { started: 'invoices' }])
    expect(await resume({ event: { type: 'allow', paths: [WORKFLOW] } })).toEqual([202, { started: 'invoices' }])
    expect(checks()).toBe(2)
    expect(await resume({ event: { type: 'gate.approved' } })).toEqual([
      409,
      { error: expect.stringMatching(/^ticket 01 waits for no approval: .*--retry/s), why: 'refused' },
    ])
    expect(await resume({ event: { type: 'allow', paths: ['secrets.env'] } })).toEqual([
      409,
      { error: 'ticket 01: its step restored no secrets.env', why: 'refused' },
    ])
    expect(checks()).toBe(2)
  })
})
