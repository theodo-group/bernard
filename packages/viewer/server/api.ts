import type { IncomingMessage, ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'
import { AttemptId } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { literalGlob } from '@bernard/orchestrator/write-scope'
import { createRunList } from '@bernard/telemetry/runs/run-list'
import { isFeatureRun } from '@bernard/telemetry/runs/summary'
import type { RunStream, Telemetry } from '@bernard/telemetry/telemetry'
import type { z } from 'zod'
import {
  type ActionResult,
  type Actions,
  type ActionsPayload,
  LaunchId,
  type OpenIssues,
  ResumeRequestSchema,
  RunRequestSchema,
  StopRequestSchema,
  type StopResult,
} from '../shared/actions.ts'
import type { Factory, Subagent } from '../shared/api.ts'
import { EXPORT_FORMATS, type ExportFormat, type ExportInterventions, type ReadProject } from '../shared/project.ts'
import { filtersOf, periodOf, readingOf } from './project-query.ts'
import { BadRequest, type Call, match, type Params, type Route } from './route.ts'
import { serveLines } from './stream.ts'
import { readSubagents } from './subagents.ts'

// biome-ignore lint/complexity/useMaxParams: Connect fixes this signature
export type Middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => void

const json = (response: ServerResponse, { status, body }: { status: number; body: unknown }) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function bodyOf<Schema extends z.ZodType>(request: IncomingMessage, schema: Schema): Promise<z.output<Schema>> {
  try {
    return parseJson(schema, { text: await text(request), file: 'the request' })
  } catch (error) {
    throw new BadRequest(error instanceof Error ? error.message : String(error))
  }
}

function postRefusal(request: IncomingMessage): { status: number; body: unknown } | undefined {
  // Warning: a page of another site can POST to localhost. Only the viewer's own page may drive a run.
  if (request.headers.origin !== `http://${request.headers.host}`) {
    return { status: 403, body: { error: 'only the viewer’s own page drives a run' } }
  }
  if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
    return { status: 415, body: { error: 'the request’s body must be JSON' } }
  }
  return undefined
}

const NO_PROJECT = { status: 404, body: { error: 'this viewer has no project page: `bernard view` does' } }

const EXPORT_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  html: 'text/html; charset=utf-8',
}

function answered(response: ServerResponse, result: ActionResult | StopResult) {
  if (!('refused' in result)) {
    return json(response, { status: 202, body: result })
  }
  const { refused, ...details } = result
  return json(response, { status: 409, body: { error: refused, ...details } })
}

/**
 * The viewer's API on the project's runs, read through its telemetry (ADR-0031): each run's trace, machines,
 * snapshots and attempts. With `actions`, it also drives a feature's run (ADR-0050). With `readProject`, it answers
 * the project page's payload, and with `exportInterventions` its export of the human interventions.
 * `version` is the factory's, which every page shows. Requests outside `/api/` go to `next`.
 */
export function createApi(
  telemetry: Telemetry,
  {
    actions,
    readProject,
    exportInterventions,
    version,
    warn = () => {},
  }: {
    actions?: Actions | undefined
    readProject?: ReadProject | undefined
    exportInterventions?: ExportInterventions | undefined
    version?: string | undefined
    warn?: (line: string) => void
  } = {},
): Middleware {
  const run = (params: Params) => params.run ?? ''
  const attempt = (params: Params) => AttemptId.parse(`${params.where}/${params.name}`)
  const signalled = new Set<number>()
  const runList = createRunList(telemetry, { driven: actions?.driven, signalled: (pid) => signalled.has(pid) })
  // The subagents of an attempt that ended no longer change: its raw output is read once.
  const endedSubagents = new Map<string, Subagent[]>()

  /** Streams a run's stream live, until the viewer leaves, or answers 404 when no run could have it. */
  const follow = ({ response, params }: Call, { stream, missing }: { stream: RunStream; missing: string }) => {
    const left = new AbortController()
    response.on('close', () => left.abort())
    const lines = telemetry.follow(run(params), { stream, signal: left.signal })
    return lines === undefined ? json(response, { status: 404, body: { error: missing } }) : serveLines(response, lines)
  }

  const driving = (response: ServerResponse, act: (actions: Actions) => Promise<unknown>) =>
    actions === undefined
      ? json(response, { status: 404, body: { error: 'this viewer drives no run: `bernard view` does' } })
      : act(actions)

  const routes: Route[] = [
    ['GET', 'factory', ({ response }) => json(response, { status: 200, body: { version } satisfies Factory })],
    ['GET', 'runs', async ({ response }) => json(response, { status: 200, body: await runList.runs() })],
    [
      'GET',
      'runs/:run/trace',
      async (call) => {
        const { params, response, url } = call
        if (!(await telemetry.runs()).some((listed) => listed.run === run(params))) {
          return json(response, { status: 404, body: { error: 'no such run' } })
        }
        if (url.searchParams.has('ended')) {
          return json(response, { status: 200, body: (await telemetry.read(run(params), { kind: 'trace' })) ?? [] })
        }
        return follow(call, { stream: { kind: 'trace' }, missing: 'no such run' })
      },
    ],
    [
      'GET',
      'runs/:run/machines',
      async ({ params, response }) => {
        const machines = await telemetry.machines(run(params))
        return machines === undefined
          ? json(response, { status: 404, body: { error: 'this run wrote no machines' } })
          : json(response, { status: 200, body: machines })
      },
    ],
    [
      'GET',
      'runs/:run/snapshots',
      async ({ params, response }) => json(response, { status: 200, body: await telemetry.snapshots(run(params)) }),
    ],
    [
      'GET',
      'runs/:run/attempts/:where/:name/log',
      (call) =>
        follow(call, { stream: { kind: 'attempt-log', attempt: attempt(call.params) }, missing: 'no such attempt' }),
    ],
    [
      'GET',
      'runs/:run/attempts/:where/:name/subagents',
      async ({ params, response, url }) => {
        const key = `${run(params)}/${attempt(params)}`
        const cached = endedSubagents.get(key)
        if (cached !== undefined) {
          return json(response, { status: 200, body: cached })
        }
        const lines = await telemetry.read(run(params), { kind: 'attempt-output', attempt: attempt(params) })
        const subagents = readSubagents(lines ?? [])
        if (url.searchParams.has('ended')) {
          endedSubagents.set(key, subagents)
        }
        return json(response, { status: 200, body: subagents })
      },
    ],
    [
      'GET',
      'project',
      async ({ response, url }) => {
        if (readProject === undefined) {
          return json(response, NO_PROJECT)
        }
        const filters = filtersOf(url)
        return json(response, { status: 200, body: await readProject(filters, readingOf(url)) })
      },
    ],
    ...EXPORT_FORMATS.map(
      (format): Route => [
        'GET',
        `project/interventions.${format}`,
        async ({ response, url }) => {
          if (exportInterventions === undefined) {
            return json(response, NO_PROJECT)
          }
          const request = { format, by: periodOf(url), reading: readingOf(url) }
          const body = await exportInterventions(filtersOf(url), request)
          response.writeHead(200, {
            'content-type': EXPORT_TYPES[format],
            'content-disposition': `attachment; filename="interventions.${format}"`,
          })
          response.end(body)
        },
      ],
    ),
    [
      'GET',
      'actions',
      ({ response }) =>
        driving(response, async ({ pipelines, trackerIssues }) =>
          json(response, {
            status: 200,
            body: { ...pipelines, tracker: trackerIssues !== undefined } satisfies ActionsPayload,
          }),
        ),
    ],
    [
      'GET',
      'tracker-issues',
      async ({ response }) => {
        if (actions?.trackerIssues === undefined) {
          return json(response, { status: 404, body: { error: 'no tracker' } })
        }
        // Warning: the error can quote the tracker's answer or the project's variables: the viewer gets none of it.
        const listed: OpenIssues | undefined = await actions.trackerIssues().catch(() => undefined)
        return listed === undefined
          ? json(response, { status: 502, body: { error: 'tracker unavailable' } })
          : json(response, { status: 200, body: listed })
      },
    ],
    [
      'GET',
      'launches',
      ({ response }) =>
        driving(response, async ({ launches }) =>
          json(response, { status: 200, body: launches((await runList.runs()).filter(isFeatureRun)) }),
        ),
    ],
    [
      'GET',
      'driven',
      ({ response }) => driving(response, async () => json(response, { status: 200, body: await runList.drivers() })),
    ],
    [
      'POST',
      'launches/:launch/dismiss',
      ({ params, response }) =>
        driving(response, async ({ dismiss }) => {
          const launch = LaunchId.safeParse(params.launch)
          if (!launch.success) {
            return json(response, { status: 400, body: { error: 'no such launch' } })
          }
          dismiss(launch.data)
          return json(response, { status: 200, body: {} })
        }),
    ],
    [
      'POST',
      'run',
      ({ response, request }) =>
        driving(response, async ({ run: start }) =>
          answered(response, await start(await bodyOf(request, RunRequestSchema))),
        ),
    ],
    [
      'POST',
      'resume',
      ({ response, request }) =>
        driving(response, async ({ resume }) => {
          const body = await bodyOf(request, ResumeRequestSchema)
          const { event } = body
          const literal = event?.type === 'allow' ? { ...event, paths: event.paths.map(literalGlob) } : event
          return answered(response, await resume({ ...body, event: literal }))
        }),
    ],
    [
      'POST',
      'stop',
      ({ response, request }) =>
        driving(response, async ({ stop }) => {
          const result = await stop(await bodyOf(request, StopRequestSchema))
          if ('stopped' in result) {
            signalled.add(result.pid)
          }
          return answered(response, result)
        }),
    ],
  ]

  const handleError = (call: Call, error: unknown) => {
    const { response, url, request } = call
    if (error instanceof BadRequest) {
      return json(response, { status: 400, body: { error: error.message } })
    }
    // The error can quote the telemetry's paths or a file's content: the viewer gets none of it. The project's skipped features carry their reason by design (ADR-0072).
    warn(`${request.method ?? 'GET'} ${url.pathname} failed: ${String(error)}`)
    if (response.headersSent) {
      response.end()
    } else {
      json(response, { status: 500, body: { error: 'the run could not be read' } })
    }
  }

  // biome-ignore lint/complexity/useMaxParams: Connect fixes this signature
  return (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) {
      return next()
    }
    const method = request.method ?? 'GET'
    const rejected = method === 'POST' ? postRefusal(request) : undefined
    if (rejected !== undefined) {
      return json(response, rejected)
    }
    const segments = url.pathname.slice('/api/'.length).split('/').filter(Boolean)
    for (const [routeMethod, pattern, handle] of routes) {
      const params = match(segments, pattern)
      if (!params || routeMethod !== method) {
        continue
      }
      const call = { params, response, url, request }
      Promise.resolve()
        .then(() => handle(call))
        .catch((error: unknown) => handleError(call, error))
      return
    }
    json(response, { status: 404, body: { error: 'not found' } })
  }
}
