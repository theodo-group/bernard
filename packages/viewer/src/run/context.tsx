import { parseTraceLine } from '@bernard/contracts/record/trace'
import { latestRun } from '@bernard/telemetry/runs/features'
import { earlierRuns, newestRun } from '@bernard/telemetry/runs/resumes'
import { isLive } from '@bernard/telemetry/runs/summary'
import { type UseQueryResult, useQueries, useQuery } from '@tanstack/react-query'
import { type ReactNode, useMemo } from 'react'
import { actionsQuery, drivenQuery, endedTraceQuery, RUNS_REFRESH_MS, runsQuery, traceUrl } from '#viewer/src/api.ts'
import { RunContext } from './current-run.ts'
import { deriveRun } from './derive.ts'
import { useDocumentTitle, useRunToasts } from './notifications/notify.ts'
import { useTail } from './tail.ts'
import type { TraceEvent } from './trace.ts'

const parseLines = (lines: string[]): TraceEvent[] => lines.flatMap((line) => parseTraceLine(line) ?? [])

const parseTraces = (results: UseQueryResult<string[]>[]) => results.map((result) => parseLines(result.data ?? []))

const isRunEnd = (event: TraceEvent) => event.type === 'run.end'

/** Follows the trace of a feature's run, its newest chain's head or the run picked, and gives its view to the pages under it. */
export function RunProvider({
  feature,
  run,
  children,
}: {
  feature: string
  run?: string | undefined
  children: ReactNode
}) {
  const { data: runs } = useQuery(runsQuery)
  const id = run ?? (runs === undefined ? undefined : latestRun(runs, feature)?.id)
  if (id === undefined) {
    return null
  }
  return (
    <FeatureRun key={id} runId={id} picked={run !== undefined}>
      {children}
    </FeatureRun>
  )
}

function FeatureRun({ runId, picked, children }: { runId: string; picked: boolean; children: ReactNode }) {
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: driven = [] } = useQuery(drivenQuery(pipelines !== undefined))
  const drivenOf = (feature: string | undefined) => driven.find((one) => one.feature === feature)
  const driverOf = (feature: string | undefined) => drivenOf(feature)?.driver
  const { data: runs } = useQuery({
    ...runsQuery,
    refetchInterval: ({ state }) => {
      const summary = state.data?.find((one) => one.id === runId)
      const resumed = summary !== undefined && !isLive(summary.status) && driverOf(summary.feature) !== undefined
      return resumed ? 1_000 : RUNS_REFRESH_MS
    },
  })
  const earlier = useMemo(() => (picked ? [] : earlierRuns(runs ?? [], runId)), [runs, runId, picked])
  const earlierEvents = useQueries({ queries: earlier.map((id) => endedTraceQuery(id)), combine: parseTraces })
  const { items, failure } = useTail(traceUrl(runId), { parse: parseTraceLine, isLast: isRunEnd })
  const feature = runs?.find((one) => one.id === runId)?.feature
  const view = useMemo(
    () =>
      deriveRun(
        [...earlier.map((run, index) => ({ run, events: earlierEvents[index] ?? [] })), { run: runId, events: items }],
        feature,
      ),
    [earlier, earlierEvents, items, runId, feature],
  )
  // The trace knows a run ended; only the server can tell a silent run was interrupted.
  const status = view.end?.status ?? runs?.find((r) => r.id === runId)?.status ?? 'running'
  const newest = newestRun(runs ?? [], runId)
  const head = feature === undefined ? undefined : latestRun(runs ?? [], feature)?.id
  const takenOver = newest !== runId ? newest : head !== undefined && head !== runId ? head : undefined
  const supersededBy = picked ? takenOver : undefined
  const superseded = takenOver !== undefined
  const live = isLive(status)
  const resuming = live || superseded ? undefined : driverOf(view.feature)
  const inbox = live && drivenOf(view.feature)?.inbox === true
  const run = useMemo(
    () => ({ id: runId, view, status, live, inbox, superseded, supersededBy, resuming, failure }),
    [runId, view, status, live, inbox, superseded, supersededBy, resuming, failure],
  )
  useDocumentTitle(run)
  useRunToasts(runId, { events: items, tickets: view.tickets })
  return <RunContext value={run}>{children}</RunContext>
}
