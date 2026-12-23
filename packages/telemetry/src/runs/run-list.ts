import type { FeatureName, StepId } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import type { RunActivity, Telemetry } from '#telemetry/telemetry.ts'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import { actorsOf, withLastActivity } from './actors.ts'
import { featureSlug } from './feature-slug.ts'
import { linkResumes } from './link-resumes.ts'
import { baselinesOf, durationsOf, type StepDuration } from './step-baselines.ts'
import { stepsOf, ticketsOf } from './steps.ts'
import { type ActorSummary, type DrivenFeature, isLive, type RunSummary, type StepBaseline } from './summary.ts'

/** A run that never wrote its end and has been silent this long was stopped, not running. */
const SILENT_MS = 15 * 60_000

const isSilent = (updatedAt: string) => Date.now() - new Date(updatedAt).getTime() > SILENT_MS

/** What a run's trace says of it, as of its last write. */
export interface TraceSummary {
  updatedAt: string
  slug: string | undefined
  pipelineName: string | undefined
  pipelineSeen: boolean
  environment: RunSummary['environment']
  end: RunSummary['status'] | undefined
  actors: ActorSummary[]
  steps: RunSummary['steps']
  durations: StepDuration[]
  tickets: RunSummary['tickets']
}

interface RunList {
  runs: () => Promise<RunSummary[]>
  drivers: () => Promise<DrivenFeature[]>
}

type Entry = { activity: RunActivity; trace: TraceSummary }

const openOf = (traces: Entry[]) => [
  ...new Set(
    traces
      .filter(({ trace }) => trace.end === undefined && !isSilent(trace.updatedAt))
      .map(({ activity }) => activity.feature),
  ),
]

/**
 * The project's runs, newest first, and the drivers of the features of those that never wrote their end. A run that
 * never wrote its end is running until it has been silent too long, its attempts' output included, or until the
 * viewer stopped its process and that process no longer drives its feature. A run's trace is read again only once the
 * run wrote since the last listing. Only the features of such runs are asked whether a process drives them, once per
 * listing.
 */
export function createRunList(
  telemetry: Telemetry,
  {
    driven = async () => [],
    signalled = () => false,
  }: {
    driven?: ((open: FeatureName[]) => Promise<DrivenFeature[]>) | undefined
    signalled?: (pid: number) => boolean
  } = {},
): RunList {
  const summaries = new Map<string, TraceSummary>()
  const summarize = async ({ run, feature, updatedAt }: RunActivity): Promise<TraceSummary> => {
    const known = summaries.get(run)
    if (known?.updatedAt === updatedAt) {
      return known
    }
    const events = parseTrace((await telemetry.read(run, { kind: 'trace' })) ?? [])
    const pipeline = events.find((e) => e.type === 'run.pipeline')
    const end = events.findLast((e) => e.type === 'run.end')?.status
    const actors = actorsOf(events)
    const summary = {
      updatedAt,
      slug: featureSlug(feature, events),
      pipelineName: pipeline?.pipelineName,
      pipelineSeen: pipeline !== undefined,
      environment: environmentOf(events),
      end,
      actors: end === undefined && !isSilent(updatedAt) ? await withLastActivity(telemetry, { run, actors }) : actors,
      steps: stepsOf({ run, pipeline }, events),
      durations: durationsOf(events),
      tickets: ticketsOf(run, events),
    }
    summaries.set(run, summary)
    return summary
  }
  const read = async (): Promise<Entry[]> => {
    const traces: Entry[] = []
    // One run at a time: a project with hundreds of runs must not open all their traces at once.
    for (const activity of await telemetry.runs()) {
      traces.push({ activity, trace: await summarize(activity) })
    }
    return traces
  }
  const runs = async () => {
    const traces = await read()
    const open = openOf(traces)
    const drivers = open.length === 0 ? [] : await driven(open)
    const drives = ({ activity }: { activity: RunActivity }) =>
      drivers.some(({ feature, driver }) => feature === activity.feature && driver.pid === activity.pid)
    const prepares = (entry: Entry) =>
      !entry.trace.pipelineSeen && entry.trace.end === undefined && !isSilent(entry.trace.updatedAt) && drives(entry)
    const stopped = (entry: { activity: RunActivity }) => signalled(entry.activity.pid) && !drives(entry)
    const { resumes, resumedBy } = linkResumes(traces, prepares)
    const baselines = baselinesOf(traces.flatMap(({ trace }) => trace.durations))
    return traces
      .filter(({ activity }) => activity.command !== 'block')
      .map((entry): RunSummary => {
        const {
          activity: { run, feature, command, pid, startedAt, startedBy },
          trace,
        } = entry
        const { slug, pipelineName, environment, updatedAt, tickets } = trace
        const status = statusOf(entry, { resumedBy, prepares, stopped })
        return {
          id: run,
          feature,
          command,
          pid,
          slug,
          pipelineName,
          status,
          startedAt,
          startedBy,
          updatedAt,
          environment,
          resumes: resumes.get(run),
          resumedBy: resumedBy.get(run),
          ...shownAs(trace, { status, baselines }),
          tickets,
        }
      })
  }
  return { runs, drivers: async () => driven(openOf(await read())) }
}

function statusOf(
  entry: Entry,
  {
    resumedBy,
    prepares,
    stopped,
  }: {
    resumedBy: Map<string, string>
    prepares: (entry: Entry) => boolean
    stopped: (entry: { activity: RunActivity }) => boolean
  },
): RunSummary['status'] {
  const { end, updatedAt, pipelineSeen } = entry.trace
  if (end !== undefined) {
    return end
  }
  if (resumedBy.has(entry.activity.run) || isSilent(updatedAt) || stopped(entry)) {
    return 'interrupted'
  }
  if (pipelineSeen) {
    return 'running'
  }
  return prepares(entry) ? 'preparing' : 'interrupted'
}

function shownAs(
  { actors, steps }: Pick<TraceSummary, 'actors' | 'steps'>,
  { status, baselines }: { status: RunSummary['status']; baselines: Map<StepId, StepBaseline> },
): Pick<RunSummary, 'actors' | 'steps'> {
  if (isLive(status)) {
    return {
      actors: actors.map((actor) =>
        actor.attempt
          ? { ...actor, attempt: { ...actor.attempt, baseline: baselines.get(actor.attempt.step) } }
          : actor,
      ),
      steps,
    }
  }
  return {
    actors: actors.map((actor) =>
      actor.attempt
        ? {
            ...actor,
            attempt: { ...actor.attempt, lastActivityAt: undefined, waitingOn: undefined, baseline: undefined },
          }
        : actor,
    ),
    steps: steps.map((step) => (step.status === 'running' ? { ...step, status: 'crashed' } : step)),
  }
}

function environmentOf(events: PastTraceEvent[]): RunSummary['environment'] {
  const event = events.findLast((e) => e.type === 'environment')
  return event && { where: event.where, action: event.action, waited: event.waited, error: event.error }
}

function parseTrace(lines: string[]): PastTraceEvent[] {
  return lines.flatMap((line) => parseTraceLine(line) ?? [])
}
