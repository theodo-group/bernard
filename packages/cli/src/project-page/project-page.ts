import type { FactoryConfig } from '@bernard/contracts/config'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { PastStart } from '@bernard/contracts/record/record'
import { type History, outcomeOf } from '@bernard/orchestrator/history/history'
import { type ReadLine, settledOutcome } from '@bernard/orchestrator/record/layout'
import { type ReadRecords, startOf } from '@bernard/orchestrator/record/records'
import {
  type FeatureRow,
  type FeatureState,
  keptBy,
  type Project,
  type ProjectFilters,
  type ProjectTotals,
  type ReadProject,
  type SkippedFeature,
} from '@bernard/viewer/shared/project'
import { roundMicro, sum } from '#cli/amounts.ts'
import { messageOf } from '#cli/errors.ts'
import { profileSteps } from '#cli/optimise/step-profile.ts'
import type { CreateRecordReads } from '#cli/records/port.ts'
import { PastRecordError } from '#cli/records/records.ts'
import { lastActivityOf, observed, openRecords } from '#cli/records/remote-records.ts'
import { isWaiting } from '#cli/status.ts'
import { titleOfInput } from '#cli/trackers/tracker.ts'
import { interventionReport } from './intervention-report.ts'
import { interventionsOf } from './interventions.ts'
import { configSummary } from './project-config.ts'

interface Read {
  row: FeatureRow
  records: ReadLine[][]
}

const summed = (values: (number | undefined)[]): number | undefined => {
  const present = values.filter((value) => value !== undefined)
  return present.length === 0 ? undefined : roundMicro(sum(present))
}

function usageOf(lines: ReadLine[]) {
  const usages = lines.flatMap((line) =>
    (line.kind === 'result' || line.kind === 'crash') && line.usage ? [line.usage] : [],
  )
  return {
    attempts: lines.filter((line) => line.kind === 'result' || line.kind === 'crash').length,
    timedAttempts: usages.length,
    durationMs: sum(usages.map(({ durationMs }) => durationMs)),
    costUsd: summed(usages.map(({ costUsd }) => costUsd)),
    aiCredits: summed(usages.map(({ aiCredits }) => aiCredits)),
    inputTokens: summed(usages.map(({ inputTokens }) => inputTokens)),
    outputTokens: summed(usages.map(({ outputTokens }) => outputTokens)),
  }
}

function stateOf(view: Awaited<ReturnType<typeof observed>>): FeatureState {
  const actors = [view.upstream, ...view.tickets]
  if (actors.every((actor) => actor.state === 'done')) {
    return 'done'
  }
  return isWaiting(view) ? 'blocked' : 'in progress'
}

function startedAt(lines: ReadLine[]): string {
  const dates = lines.flatMap((line) => (line.at === undefined ? [] : [line.at])).toSorted()
  return dates[0] ?? new Date(0).toISOString()
}

function titleOf({ trackerKey, input }: Pick<PastStart, 'trackerKey' | 'input'>): string | undefined {
  if (trackerKey === undefined || input === undefined) {
    return undefined
  }
  return titleOfInput(input)
}

function totalsOf(reads: Read[]): ProjectTotals {
  const usage = usageOf(reads.flatMap(({ records }) => records.flat()))
  const rows = reads.map(({ row }) => row)
  return {
    features: rows.length,
    ticketsDone: sum(rows.map(({ ticketsDone }) => ticketsDone)),
    ticketsTotal: sum(rows.map(({ ticketsTotal }) => ticketsTotal)),
    attempts: usage.attempts,
    timedAttempts: usage.timedAttempts,
    durationMs: usage.durationMs,
    ...(usage.costUsd !== undefined && { costUsd: usage.costUsd }),
    ...(usage.aiCredits !== undefined && { aiCredits: usage.aiCredits }),
    ...(usage.inputTokens !== undefined && { inputTokens: usage.inputTokens }),
    ...(usage.outputTokens !== undefined && { outputTokens: usage.outputTokens }),
  }
}

export function projectPage(
  config: FactoryConfig,
  options: { cwd: string; createRecordReads: CreateRecordReads; env: Record<string, string | undefined> },
): ReadProject {
  const summary = configSummary(config)
  let current: { reading: string | undefined; loaded: Promise<Loaded> } | undefined
  const start = (reading: string | undefined) => {
    const loaded = loadFeatures(options)
    current = { reading, loaded }
    loaded.catch(() => {
      if (current?.loaded === loaded) {
        current = undefined
      }
    })
    return loaded
  }
  // The records are read as the viewer starts: the first reading the page asks for takes that one over.
  void start(undefined)
  const load = (reading: string) => {
    if (current?.reading === reading) {
      return current.loaded
    }
    if (current !== undefined && current.reading === undefined) {
      current.reading = reading
      return current.loaded
    }
    return start(reading)
  }
  return async (filters: ProjectFilters, reading: string): Promise<Project> => {
    const { reads, skipped } = await load(reading)
    const keptReads = reads.filter(({ row }) => keptBy(filters)(row))
    return {
      config: summary,
      features: keptReads.map(({ row }) => row).toSorted((a, b) => b.lastActivity.localeCompare(a.lastActivity)),
      totals: totalsOf(keptReads),
      steps: profileSteps(keptReads.flatMap(({ records }) => records)),
      interventions: interventionReport(
        keptReads.map(({ row }) => row),
        filters,
      ),
      skipped,
    }
  }
}

interface Loaded {
  reads: Read[]
  skipped: Project['skipped']
}

async function loadFeatures(options: {
  cwd: string
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<Loaded> {
  const repo = await openRecords(options)
  try {
    const names = (await repo.features()).toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    const featureReads = await Promise.all(
      names.map(async (feature): Promise<Read | SkippedFeature> => {
        try {
          return await readFeature(repo, feature)
        } catch (error) {
          return { feature, reason: messageOf(error) }
        }
      }),
    )
    return {
      reads: featureReads.filter((featureRead) => 'row' in featureRead),
      skipped: featureReads.filter((featureRead) => 'reason' in featureRead),
    }
  } finally {
    await repo.close()
  }
}

async function readFeature(repo: Awaited<ReturnType<typeof openRecords>>, feature: FeatureName): Promise<Read> {
  try {
    const read = await repo.read(feature)
    const view = await observed(feature, { ...read, naming: repo.naming })
    return readOf(feature, {
      records: read.records,
      start: startOf(feature, read.records),
      state: stateOf(view),
      delivered: view.tickets.filter((ticket) => ticket.state === 'done').map(({ ticket }) => ticket),
    })
  } catch (error) {
    if (!(error instanceof PastRecordError)) {
      throw error
    }
    const { history } = error
    const { ended, done } = outcomeOf(history)
    return readOf(feature, {
      records: history,
      start: history.start,
      state: ended ? 'done' : 'unfinished',
      delivered: done,
      past: pastOf(history),
    })
  }
}

function readOf(
  feature: FeatureName,
  {
    records,
    start,
    state,
    delivered,
    past,
  }: {
    records: ReadRecords
    start: Pick<PastStart, 'at' | 'trackerKey' | 'input' | 'factory'>
    state: FeatureState
    delivered: TicketId[]
    past?: FeatureRow['past']
  },
): Read {
  const lines = linesOf(records)
  const usage = usageOf(lines.flat())
  const title = titleOf(start)
  const started = start.at ?? startedAt(lines.flat())
  return {
    records: lines,
    row: {
      feature,
      state,
      startedAt: started,
      lastActivity: lastActivityOf(records).toISOString(),
      attempts: usage.attempts,
      durationMs: usage.durationMs,
      ...(usage.costUsd !== undefined && { costUsd: usage.costUsd }),
      ...(usage.aiCredits !== undefined && { aiCredits: usage.aiCredits }),
      ticketsDone: delivered.length,
      ticketsTotal: Object.keys(records.tickets).length,
      delivered,
      ...(start.trackerKey !== undefined && { trackerKey: start.trackerKey }),
      ...(title !== undefined && { title }),
      ...(start.factory !== undefined && { factory: start.factory }),
      interventions: interventionsOf(records, started),
      ...(past !== undefined && { past }),
    },
  }
}

function pastOf({ start, feature }: History): NonNullable<FeatureRow['past']> {
  const settled = feature.flatMap((line) => settledOutcome(line) ?? [])
  const slug =
    settled.findLast(({ outcome }) => outcome.result === 'passed' && outcome.slug)?.outcome.slug ?? start.slug
  const created = settled.findLastIndex(({ step, outcome }) => step === 'tickets' && outcome.result === 'passed')
  const upstream = created === -1 ? settled : settled.slice(0, created + 1)
  return { ...(slug !== undefined && { slug }), upstreamSteps: new Set(upstream.map(({ step }) => step)).size }
}

function linesOf(records: ReadRecords): ReadLine[][] {
  return [records.feature, ...Object.values(records.tickets)]
}
