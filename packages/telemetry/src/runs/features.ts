import type { FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import { standing } from '@bernard/orchestrator/status/standing'
import { isIn, type LaneTone, laneOf } from './lanes.ts'
import { earlierRuns } from './resumes.ts'
import { gateWaitedAt, withDetours } from './steps.ts'
import { type AttemptRef, isFeatureRun, isLive, type RunSummary, type StepStatus } from './summary.ts'

export type TicketState = LaneTone | 'done' | 'idle'

export interface FeatureSummary {
  feature: FeatureName
  slug?: string | undefined
  latest: RunSummary
  runs: number
  startedBy: string[]
  steps: {
    step: StepId
    downstream?: true | undefined
    status?: StepStatus | 'waiting' | undefined
    current: boolean
    lastAttempt?: AttemptRef | undefined
  }[]
  tickets: {
    id: TicketId
    title?: string | undefined
    state: TicketState
    step?: string | undefined
    place?: number | undefined
    lastAttempt?: AttemptRef | undefined
  }[]
}

const newestFirst = (a: RunSummary, b: RunSummary) => b.startedAt.localeCompare(a.startedAt)

/** The runs of a feature, every chain included, newest first. */
export const runsOfFeature = (runs: RunSummary[], feature: string) =>
  runs.filter((run) => run.feature === feature && isFeatureRun(run)).sort(newestFirst)

/** The head of the feature's newest chain: the run its page shows with no run picked. */
export const latestRun = (runs: RunSummary[], feature: string) =>
  runsOfFeature(runs, feature).find((run) => run.resumedBy === undefined)

export function featureSummaries(runs: RunSummary[]): FeatureSummary[] {
  const byId = new Map(runs.map((run) => [run.id, run]))
  const byFeature = new Map<FeatureName, FeatureSummary>()
  for (const run of runs) {
    if (!byFeature.has(run.feature) && latestRun(runs, run.feature) === run) {
      const resumed = earlierRuns(runs, run.id)
        .reverse()
        .flatMap((id) => byId.get(id) ?? [])
      byFeature.set(run.feature, {
        ...summarize(run.feature, { latest: run, runs: [run, ...resumed] }),
        startedBy: startersOf(runsOfFeature(runs, run.feature)),
      })
    }
  }
  return [...byFeature.values()]
}

const startersOf = (runs: RunSummary[]) => [
  ...new Set(runs.toReversed().flatMap((run) => (run.startedBy === undefined ? [] : [run.startedBy]))),
]

function summarize(
  feature: FeatureName,
  { latest, runs }: { latest: RunSummary; runs: RunSummary[] },
): Omit<FeatureSummary, 'startedBy'> {
  const actor = (name: string) => {
    for (const run of runs) {
      const found = run.actors.find((a) => a.actor === name)
      if (found) {
        return { run, actor: found }
      }
    }
    return undefined
  }
  const featureActor = actor('feature')?.actor
  const featurePaths = (featureActor?.paths ?? []).map((path) => path.split(CALL_SEPARATOR)[0] ?? path)
  const gate = gateWaitedAt(featureActor?.view)
  const steps = runs.toReversed().reduce<StepId[]>(
    (shown, run) =>
      withDetours(
        shown,
        run.steps.map(({ step }) => step),
      ),
    [],
  )
  const tickets = runs.find((run) => run.tickets.length > 0)?.tickets ?? []
  const lastTicketAttempt = (id: TicketId) =>
    runs.flatMap((run) => run.tickets).find((t) => t.id === id && t.lastAttempt !== undefined)?.lastAttempt
  return {
    feature,
    slug: runs.find((run) => run.slug !== undefined)?.slug,
    latest,
    runs: runs.length,
    steps: steps.map((step) => {
      const ofStep = runs.flatMap((run) => run.steps).filter((s) => s.step === step)
      const status = ofStep.find((s) => s.status !== undefined)?.status
      const downstream = ofStep.find((s) => s.downstream)?.downstream
      return {
        step,
        downstream,
        status: gate === step ? 'waiting' : (status ?? (tickets.length > 0 && !downstream ? 'passed' : undefined)),
        current: isIn(featurePaths, step),
        lastAttempt: ofStep.find((s) => s.lastAttempt !== undefined)?.lastAttempt,
      }
    }),
    tickets: tickets.map(({ id, title }) => {
      const lastAttempt = lastTicketAttempt(id)
      const found = actor(`ticket-${id}`)
      if (!found) {
        return { id, title, state: 'idle', lastAttempt }
      }
      const view = found.actor.view && standing(found.actor.view, { driven: isLive(found.run.status) })
      if (view === undefined ? found.actor.paths.includes('DONE') : view.state === 'done') {
        return { id, title, state: 'done', lastAttempt }
      }
      const lane = view && laneOf(view)
      return {
        id,
        title,
        state: lane?.tone ?? 'idle',
        step: lane?.step || found.actor.attempt?.step,
        place: lane?.tone === 'queued' ? lane.place : undefined,
        lastAttempt,
      }
    }),
  }
}
