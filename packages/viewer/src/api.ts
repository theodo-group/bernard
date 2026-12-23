import type { AttemptId } from '@bernard/contracts/ids'
import type { DrivenFeature, RunSummary } from '@bernard/telemetry/runs/summary'
import { queryOptions } from '@tanstack/react-query'
import type { z } from 'zod'
import {
  type ActionResult,
  type ActionsPayload,
  activeLaunch,
  type Launch,
  type OpenIssues,
  type ResumeRequestSchema,
  type RunRequestSchema,
  type StopRequestSchema,
  type StopResult,
} from '#viewer/shared/actions.ts'
import type { Factory, Machines, Snapshots, Subagent } from '#viewer/shared/api.ts'
import type { ExportFormat, Project, ProjectFilters } from '#viewer/shared/project.ts'

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path)
  const body = await response.json()
  if (!response.ok) {
    throw new Error(typeof body?.error === 'string' ? body.error : `${path}: ${response.status}`)
  }
  return body
}

export const RUNS_REFRESH_MS = 10_000

/** The runs refresh slowly: a new one appears when `bernard run` starts. */
export const runsQuery = queryOptions({
  queryKey: ['runs'],
  queryFn: () => get<RunSummary[]>('/api/runs'),
  refetchInterval: RUNS_REFRESH_MS,
})

export const factoryQuery = queryOptions({
  queryKey: ['factory'],
  queryFn: () => get<Factory>('/api/factory'),
  staleTime: Number.POSITIVE_INFINITY,
})

export const machinesQuery = (runId: string) =>
  queryOptions({
    queryKey: ['runs', runId, 'machines'],
    queryFn: () => get<Machines>(`/api/runs/${runId}/machines`),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })

export const snapshotsQuery = (runId: string, live: boolean) =>
  queryOptions({
    queryKey: ['runs', runId, 'snapshots'],
    queryFn: () => get<Snapshots>(`/api/runs/${runId}/snapshots`),
    refetchInterval: live ? 2_000 : false,
  })

/** `attempt` is `<where>/<name>`, after the attempt's log. Its subagents change only while it runs. */
export const subagentsQuery = (
  { runId, attempt }: { runId: string; attempt: AttemptId },
  { running, enabled }: { running: boolean; enabled: boolean },
) =>
  queryOptions({
    enabled,
    queryKey: ['runs', runId, 'attempts', attempt, 'subagents'],
    queryFn: () => get<Subagent[]>(`/api/runs/${runId}/attempts/${attempt}/subagents${running ? '' : '?ended'}`),
    refetchInterval: running ? 4_000 : false,
    staleTime: running ? 0 : Number.POSITIVE_INFINITY,
  })

export const attemptLogUrl = (runId: string, attempt: AttemptId) => `/api/runs/${runId}/attempts/${attempt}/log`

export const traceUrl = (runId: string) => `/api/runs/${runId}/trace`

export const actionsQuery = queryOptions({
  queryKey: ['actions'],
  queryFn: () => get<ActionsPayload>('/api/actions'),
  staleTime: Number.POSITIVE_INFINITY,
  retry: false,
})

export const TRACKER_ISSUES_STALE_MS = 60_000

export const trackerIssuesQuery = queryOptions({
  queryKey: ['tracker-issues'],
  queryFn: () => get<OpenIssues>('/api/tracker-issues'),
  staleTime: TRACKER_ISSUES_STALE_MS,
  retry: false,
  refetchOnWindowFocus: false,
})

export const launchesQuery = queryOptions({
  queryKey: ['launches'],
  queryFn: () => get<Launch[]>('/api/launches'),
  refetchInterval: (query) => (query.state.data?.some(activeLaunch) ? 1_000 : 5_000),
  retry: false,
})

export const drivenQuery = (enabled: boolean) =>
  queryOptions({
    enabled,
    queryKey: ['driven'],
    queryFn: () => get<DrivenFeature[]>('/api/driven'),
    refetchInterval: 2_000,
    retry: false,
  })

type Refusal<Why> = {
  refused: string
  why?: Why | undefined
  install?: string | undefined
  guide?: string | undefined
}

export type Sent =
  | { started: string }
  | { answered: string }
  | Refusal<Extract<ActionResult, { refused: string }>['why']>

export type Stopped = { stopped: string } | Refusal<Extract<StopResult, { refused: string }>['why']>

async function post<Accepted, Why>(
  path: string,
  { body, accepted }: { body: unknown; accepted: (answer: Record<string, unknown>) => Accepted },
): Promise<Accepted | Refusal<Why>> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const answer = await response.json()
  if (response.ok) {
    return accepted(answer)
  }
  return {
    refused: typeof answer?.error === 'string' ? answer.error : `${path}: ${response.status}`,
    why: answer?.why,
    install: typeof answer?.install === 'string' ? answer.install : undefined,
    guide: typeof answer?.guide === 'string' ? answer.guide : undefined,
  }
}

export const startRun = (body: z.input<typeof RunRequestSchema>): Promise<Sent> =>
  post('/api/run', { body, accepted: ({ started }) => ({ started: String(started) }) })

export const resumeRun = (body: z.input<typeof ResumeRequestSchema>): Promise<Sent> =>
  post('/api/resume', {
    body,
    accepted: ({ started, answered }) =>
      answered === undefined ? { started: String(started) } : { answered: String(answered) },
  })

export const stopRun = (body: z.input<typeof StopRequestSchema>): Promise<Stopped> =>
  post('/api/stop', { body, accepted: ({ stopped }) => ({ stopped: String(stopped) }) })

export async function dismissLaunch(launch: string): Promise<void> {
  await fetch(`/api/launches/${launch}/dismiss`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
}

export const endedTraceQuery = (runId: string) =>
  queryOptions({
    queryKey: ['runs', runId, 'trace'],
    queryFn: () => get<string[]>(`/api/runs/${runId}/trace?ended`),
    staleTime: Number.POSITIVE_INFINITY,
  })

function projectSearch(filters: ProjectFilters, reading: string): URLSearchParams {
  const query = new URLSearchParams({ reading })
  for (const state of filters.states ?? []) {
    query.append('state', state)
  }
  if (filters.from) {
    query.set('from', filters.from)
  }
  if (filters.to) {
    query.set('to', filters.to)
  }
  for (const feature of filters.features ?? []) {
    query.append('feature', feature)
  }
  for (const step of filters.steps ?? []) {
    query.append('step', step)
  }
  return query
}

/** The project page reads its payload once: a change in the records shows when the page asks again, never by polling. */
export const projectQuery = (filters: ProjectFilters, reading: () => string) =>
  queryOptions({
    queryKey: ['project', filters],
    queryFn: () => get<Project>(`/api/project?${projectSearch(filters, reading())}`),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })

export const interventionsExportUrl = (
  format: ExportFormat,
  { filters, reading }: { filters: ProjectFilters; reading: string },
) => `/api/project/interventions.${format}?${projectSearch(filters, reading)}`
