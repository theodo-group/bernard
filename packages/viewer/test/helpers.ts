import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener, request, type Server } from 'node:http'
import { join } from 'node:path'
import { DecisionId, FeatureName } from '@bernard/contracts/ids'
import type { RunIdentity } from '@bernard/contracts/record/run-identity'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { DrivenFeature } from '@bernard/telemetry/runs/summary'
import type { RunWriter, Telemetry } from '@bernard/telemetry/telemetry'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { tempFolder } from '@bernard/testing/temp-folder'
import type { Browser, BrowserContextOptions, Page } from 'playwright'
import { afterEach, beforeEach, expect } from 'vitest'
import { z } from 'zod'
import { createApi } from '#viewer/server/api.ts'
import type { ActionResult, Actions, Launch, LaunchedRun } from '#viewer/shared/actions.ts'

export const IDENTITY = aRunIdentity()

export let dir: string
export let telemetry: Telemetry
export let server: Server | undefined

export function replaceTelemetry(replacement: Telemetry) {
  telemetry = replacement
}

export function newPage(browser: Browser, options: BrowserContextOptions = {}): Promise<Page> {
  return browser.newPage({ locale: 'en', timezoneId: 'UTC', ...options })
}

export function setUpViewer() {
  beforeEach(() => {
    dir = tempFolder('bernard-viewer-')
    telemetry = jsonlTelemetry(join(dir, 'runs'))
  })

  afterEach(() => {
    server?.closeAllConnections()
    server?.close()
    server = undefined
  })
}

/** The API on the telemetry, listening on a free port. */
export async function api(actions?: Actions): Promise<string> {
  const middleware = createApi(telemetry, { actions })
  return listen((request, response) => middleware(request, response, () => response.end('the page')))
}

export async function listen(handler: RequestListener): Promise<string> {
  server = createServer(handler)
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${portOf(server)}`
}

export function portOf(listening: Server): number {
  const address = listening.address()
  if (address === null || typeof address === 'string') {
    throw new Error('not listening on a port')
  }
  return address.port
}

export const trace = (run: RunWriter, event: object) => run.append({ kind: 'trace' }, JSON.stringify(event))

/**
 * The first `count` lines of a stream of server-sent events, each one a JSON string, or fewer if the stream ends.
 * `onFirst` runs once the first line arrived: the stream is followed by then.
 */
export async function events(
  url: string,
  { count, onFirst = () => {} }: { count: number; onFirst?: () => void },
): Promise<string[]> {
  const abort = new AbortController()
  const response = await fetch(url, { signal: abort.signal })
  expect(response.headers.get('content-type')).toBe('text/event-stream')
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  let first = false
  const lines = () => [...text.matchAll(/^data: (.*)$/gm)].map(([, data]) => JSON.parse(data ?? ''))
  while (reader && lines().length < count) {
    const { value, done } = await reader.read()
    if (done) {
      break
    }
    text += value
    if (!first && lines().length > 0) {
      first = true
      onFirst()
    }
  }
  abort.abort()
  return lines()
}

/** A run folder of the JSON lines telemetry, written by hand and last touched at `updatedAt`. */
export function writtenRun(
  run: string,
  { events, updatedAt, identity = {} }: { events: object[]; updatedAt: Date; identity?: Partial<RunIdentity> },
) {
  mkdirSync(join(dir, 'runs', run), { recursive: true })
  writeFileSync(join(dir, 'runs', run, 'run.json'), JSON.stringify({ ...IDENTITY, ...identity }))
  writeFileSync(join(dir, 'runs', run, 'events.jsonl'), events.map((e) => `${JSON.stringify(e)}\n`).join(''))
  utimesSync(join(dir, 'runs', run, 'events.jsonl'), updatedAt, updatedAt)
  utimesSync(join(dir, 'runs', run), updatedAt, updatedAt)
}

/** The API, told that a process drives each of the `drivers`' features. */
export function apiDrivenBy(...drivers: { feature: string; pid: number }[]): Promise<string> {
  const driven = drivers.map(({ feature, pid }) => ({
    feature,
    driver: { pid, since: '2026-10-28T10:05:00.000Z' },
    inbox: true,
  }))
  return api({ ...recorded().actions, driven: async () => driven })
}

export async function listedRuns(url: string): Promise<object[]> {
  const runs = z
    .array(
      z.looseObject({
        steps: z.unknown(),
        tickets: z.unknown(),
        updatedAt: z.unknown(),
        pid: z.unknown(),
        pipelineName: z.unknown().optional(),
      }),
    )
    .parse(await (await fetch(`${url}/api/runs`)).json())
  return runs.map(
    ({ steps: _steps, tickets: _tickets, updatedAt: _updatedAt, pid: _pid, pipelineName: _pipelineName, ...run }) =>
      run,
  )
}

/** A GET with the `Host` header given, which fetch would not send. */
export function getWithHost(port: number, host: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: '/api/runs', headers: { host } }, (response) => {
      response.resume()
      resolve(response.statusCode)
    })
      .on('error', reject)
      .end()
  })
}

export const LAUNCH = 'f3c1b2a0-launch'

export const DRIVEN: DrivenFeature = {
  feature: 'invoices',
  driver: { pid: 4343, since: '2026-10-28T10:05:00.000Z' },
  inbox: true,
}

export const BOOTING: Launch = {
  id: LAUNCH,
  command: 'run',
  feature: 'invoices',
  state: 'booting',
  at: { checking: '2026-10-28T09:00:00.000Z', spawning: '2026-10-28T09:00:02.000Z' },
  pid: 4242,
  log: ['Claude Code sessions use CLAUDE_CODE_OAUTH_TOKEN'],
}

export function recorded(result?: ActionResult) {
  const runs: Omit<Parameters<Actions['run']>[0], 'launch'>[] = []
  const resumes: Omit<Parameters<Actions['resume']>[0], 'launch'>[] = []
  const stops: Parameters<Actions['stop']>[0][] = []
  const launched: string[] = []
  const listedWith: LaunchedRun[][] = []
  const dismissed: string[] = []
  const actions: Actions = {
    pipelines: { names: ['feature', 'bugfix'], defaultPipeline: 'feature', generated: [] },
    run: async ({ launch, ...request }) => {
      launched.push(launch)
      runs.push(request)
      return result ?? { started: request.feature ?? FeatureName.parse(`${request.pipeline}-2026-10-28`) }
    },
    resume: async ({ launch, ...request }) => {
      launched.push(launch)
      resumes.push(request)
      return result ?? { started: request.feature }
    },
    stop: async (request) => {
      stops.push(request)
      return { stopped: request.feature, pid: DRIVEN.driver.pid }
    },
    launches: (runs) => {
      listedWith.push(runs)
      return [BOOTING]
    },
    dismiss: (launch) => {
      dismissed.push(launch)
    },
    driven: async () => [DRIVEN],
  }
  return { actions, runs, resumes, stops, launched, listedWith, dismissed }
}

export function post(
  url: string,
  { path, body, headers = {} }: { path: string; body: string | object; headers?: Record<string, string> },
) {
  return fetch(`${url}${path}`, {
    method: 'POST',
    headers: { origin: url, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify({ launch: LAUNCH, ...body }),
  })
}

export const decision = {
  id: DecisionId.parse('currency'),
  question: 'Which currency?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  options: ['USD'],
}

export function stalled() {
  const run = telemetry.start(IDENTITY)
  trace(run, {
    at: '2026-10-28T09:00:00.000Z',
    type: 'run.pipeline',
    pipelineName: 'feature',
    pipeline: {},
  })
  trace(run, { at: '2026-10-28T10:00:00.000Z', type: 'run.end', status: 'stalled', waiting: [], done: [] })
  run.snapshot('feature', {
    status: 'active',
    value: 'upstream',
    context: {},
    waiting: { on: 'retry', step: 'tickets', reason: 'the tracker is down' },
  })
  run.snapshot('ticket-01', {
    status: 'active',
    value: 'human-review',
    context: {},
    waiting: { on: 'human', step: 'human-review', accepts: ['gate.approved', 'pr.merged'] },
  })
  run.snapshot('ticket-02', {
    status: 'active',
    value: { implement: 'awaitingAnswers' },
    context: {},
    waiting: {
      on: 'answers',
      step: 'implement',
      decisions: [
        decision,
        { id: DecisionId.parse('rounding'), question: 'Round?', choice: 'Up', why: 'The spec rounds up.' },
      ],
    },
  })
  run.snapshot('ticket-03', {
    status: 'active',
    value: { implement: 'failed' },
    context: {},
    waiting: {
      on: 'retry',
      step: 'implement',
      error: 'out of scope',
      restored: ['.github/ci.yml', 'docs/**', 'src/routes/[id].tsx'],
    },
  })
  run.snapshot('ticket-04', {
    status: 'active',
    value: { implement: 'failed' },
    context: {},
    waiting: { on: 'retry', step: 'implement', error: 'tests red' },
  })
}
