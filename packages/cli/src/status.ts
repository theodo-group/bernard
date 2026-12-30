import { join, resolve } from 'node:path'
import { FeatureName } from '@bernard/contracts/ids'
import { UnparsableError } from '@bernard/contracts/json'
import { type History, type Outcome, outcomeOf } from '@bernard/orchestrator/history/history'
import { queuedFeature, type WorkspaceQueue } from '@bernard/orchestrator/status/queued'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import { resumeCommand } from './answers/resume-command.ts'
import { actorLines } from './answers/waits.ts'
import { loadConfig } from './config.ts'
import { messageOf } from './errors.ts'
import { type Holder, heldFeatures } from './processes/lock.ts'
import type { CreateRecordReads } from './records/port.ts'
import { NoRecordError, PastRecordError, ReplayError } from './records/records.ts'
import { lastActivityOf, observed, openRecords } from './records/remote-records.ts'
import { formatMinute } from './time.ts'

/** A feature as its records leave it, and when its records last moved. */
export interface FeatureStatus {
  view: FeatureView
  lastActivity: Date
  driver?: Holder | undefined
}

export interface PastFeature {
  feature: FeatureName
  outcome: Pick<Outcome, 'ended' | 'done'>
  tickets: number
  lastActivity: Date
}

/** A feature whose records do not parse or do not replay, and why. */
export interface UnreadableFeature {
  feature: FeatureName
  why: string
}

/**
 * The features the project's records hold, the most recently active first, at most `limit` of them. Read through
 * the records port (IDR records-and-resume), whatever store the project's config names. A feature whose records do not parse is
 * unreadable whatever its activity; one of the `limit` latest is unreadable when its records do not replay.
 */
export async function featureStatuses(options: {
  cwd: string
  limit: number
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<{ statuses: FeatureStatus[]; past: PastFeature[]; unreadable: UnreadableFeature[] }> {
  const repo = await openRecords(options)
  const unreadable: UnreadableFeature[] = []
  const orUnreadable = async <Value>(feature: FeatureName, readValue: () => Promise<Value>): Promise<Value[]> => {
    try {
      return [await readValue()]
    } catch (error) {
      if (!(error instanceof UnparsableError || error instanceof ReplayError)) {
        throw error
      }
      unreadable.push({ feature, why: messageOf(error).replace(/\s*\n\s*/g, ' ') })
      return []
    }
  }
  try {
    const features = await repo.features()
    const featureRecords = await Promise.all(
      features.map((feature) => orUnreadable(feature, () => readOrPast(repo, feature))),
    )
    const latest = featureRecords
      .flat()
      .sort((a, b) => b.lastActivity.getTime() - a.lastActivity.getTime())
      .slice(0, options.limit)
    const statuses = await Promise.all(
      latest.flatMap((read) =>
        'outcome' in read
          ? []
          : [
              orUnreadable(read.feature, async () => ({
                view: await observed(read.feature, { ...read, naming: repo.naming }),
                lastActivity: read.lastActivity,
                driver: repo.driver(read.feature),
              })),
            ],
      ),
    )
    return {
      statuses: statuses.flat(),
      past: latest.flatMap((read) => ('outcome' in read ? [read] : [])),
      unreadable: unreadable.toSorted((a, b) => a.feature.localeCompare(b.feature)),
    }
  } finally {
    await repo.close()
  }
}

type OpenRecords = Awaited<ReturnType<typeof openRecords>>

async function readOrPast(
  repo: OpenRecords,
  feature: FeatureName,
): Promise<Awaited<ReturnType<OpenRecords['read']>> | PastFeature> {
  try {
    return await repo.read(feature)
  } catch (error) {
    if (!(error instanceof PastRecordError)) {
      throw error
    }
    return pastFeature(feature, error.history)
  }
}

export function pastFeature(feature: FeatureName, history: History): PastFeature {
  return {
    feature,
    outcome: outcomeOf(history),
    tickets: Object.keys(history.tickets).length,
    lastActivity: lastActivityOf(history),
  }
}

/** One feature as its records leave it. */
export async function featureStatus(options: {
  cwd: string
  feature: FeatureName
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<FeatureStatus> {
  const repo = await openRecords(options)
  try {
    const { records, copyOf, lastActivity } = await repo.read(options.feature)
    return {
      view: await observed(options.feature, { records, copyOf, naming: repo.naming }),
      lastActivity,
      driver: repo.driver(options.feature),
    }
  } finally {
    await repo.close()
  }
}

/**
 * One feature as its records leave it, or undefined when it has none. With `retryLowercase`, a tracker key names
 * the feature of its lowercase id. Any other failure to read the records surfaces.
 */
export async function recordedStatus(options: {
  cwd: string
  feature: FeatureName
  retryLowercase?: boolean
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<FeatureStatus | undefined> {
  const ids = options.retryLowercase
    ? new Set([options.feature, FeatureName.parse(options.feature.toLowerCase())])
    : [options.feature]
  for (const feature of ids) {
    try {
      return await featureStatus({
        cwd: options.cwd,
        feature,
        createRecordReads: options.createRecordReads,
        env: options.env,
      })
    } catch (error) {
      if (!(error instanceof NoRecordError)) {
        throw error
      }
    }
  }
  return undefined
}

export async function drivenFeatures(cwd: string): Promise<{ feature: FeatureName; driver: Holder }[]> {
  const root = resolve(cwd)
  const config = await loadConfig(join(root, '.factory'))
  return heldFeatures(root, config.paths.scratch)
}

/**
 * The statuses, each feature that has a step running and no process driving it from this checkout given the one
 * `driverOf` finds in its run session: on Coder, the run session and its lock are in the feature's workspace.
 */
export function withRunSessions(
  statuses: FeatureStatus[],
  driverOf: (feature: FeatureName) => Promise<Holder | undefined>,
): Promise<FeatureStatus[]> {
  return Promise.all(
    statuses.map(async (status) =>
      status.driver === undefined && hasRunningStep(status.view)
        ? { ...status, driver: await driverOf(status.view.feature) }
        : status,
    ),
  )
}

export function withWorkspaceQueues(
  statuses: FeatureStatus[],
  queueOf: (feature: FeatureName, driver: Holder) => Promise<WorkspaceQueue>,
): Promise<FeatureStatus[]> {
  return Promise.all(
    statuses.map(async (status) =>
      status.driver === undefined
        ? status
        : { ...status, view: queuedFeature(status.view, await queueOf(status.view.feature, status.driver)) },
    ),
  )
}

function hasRunningStep(view: FeatureView): boolean {
  return [view.upstream, ...view.tickets].some((actor) => actor.state === 'running')
}

export function recordlessLines(driven: { feature: FeatureName; driver: Holder }[]): string[] {
  return driven.map(({ feature, driver }) => `${feature}  no record on the remote yet  running, process ${driver.pid}`)
}

export function unreadableLines(unreadable: UnreadableFeature[]): string[] {
  return unreadable.map(({ feature, why }) => `${feature}  unreadable: ${why}`)
}

export function pastLines(past: PastFeature[]): string[] {
  return past.map(({ feature, outcome, tickets, lastActivity }) => {
    const progress = outcome.ended ? 'DONE' : `unfinished, ${outcome.done.length}/${tickets} done`
    return `${feature}  ${progress}  ${formatDate(lastActivity)}  recorded on a pipeline this version cannot resume`
  })
}

export function isWaiting(view: FeatureView): boolean {
  return [view.upstream, ...view.tickets].some((actor) => actor.state === 'waiting')
}

/** One line per feature, its tickets done, waiting on someone, or still in progress. */
export function featureLines(statuses: FeatureStatus[]): string[] {
  const width = Math.max(0, ...statuses.map(({ view }) => view.feature.length))
  return statuses.map(({ view, lastActivity, driver }) => {
    const all = [view.upstream, ...view.tickets]
    const done = view.tickets.filter((ticket) => ticket.state === 'done').length
    const waiting = all.filter((actor) => actor.state === 'waiting').length
    const queued = all.filter((actor) => actor.state === 'queued').length
    const progress = all.every((actor) => actor.state === 'done')
      ? 'DONE'
      : [
          view.upstream.state === 'done' ? `${done}/${view.tickets.length} done` : 'upstream',
          ...(waiting > 0 ? [`${waiting} waiting`] : []),
          ...(queued > 0 ? [`${queued} queued`] : []),
          'in progress',
        ].join(', ')
    const running = driver === undefined ? '' : `  running, process ${driver.pid}`
    return `${view.feature.padEnd(width)}  ${progress.padEnd(34)}  ${formatDate(lastActivity)}${running}`
  })
}

/**
 * Where the feature's own steps and each of its tickets stand, with the command that answers each one waiting on
 * a human. The commands repeat `flags` after the feature.
 */
export function featureDetail({ view, lastActivity, driver }: FeatureStatus, flags: string[]): string[] {
  const inProgress = driver === undefined && hasRunningStep(view)
  const running =
    driver === undefined
      ? ''
      : ` · running, process ${driver.pid} since ${formatDate(new Date(driver.since))}: \`${['bernard', 'attach', view.feature, ...flags].join(' ')}\` follows it`
  return [
    `feature ${view.feature} · last activity ${formatDate(lastActivity)}${running}`,
    '',
    ...actorLines(view, { flags, driven: driver !== undefined }).map((line) => `  ${line}`),
    ...(inProgress
      ? [
          '',
          `A step without a result is running, or its run stopped: \`${resumeCommand({ feature: view.feature, ticket: undefined, flags })}\` carries a stopped run on.`,
        ]
      : []),
  ]
}

function formatDate(date: Date): string {
  return date.getTime() === 0 ? 'unknown' : formatMinute(date)
}
