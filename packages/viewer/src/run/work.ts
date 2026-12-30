import type { AttemptId, TicketId, WorkId } from '@bernard/contracts/ids'
import type { WorkKind } from '@bernard/contracts/record/trace'
import type { WorkAround, WorkAttribution } from '@bernard/telemetry/work-attribution'
import type { TFunction } from 'i18next'
import type { Format } from '#viewer/src/format-for.ts'
import type { Attempt, RunView } from './derive.ts'
import type { WorkEvent } from './trace.ts'

export interface Work {
  run: string
  id: WorkId
  where: string
  ticket?: TicketId | undefined
  kind: WorkKind
  queuedAt: string
  startedAt?: string | undefined
  endedAt?: string | undefined
  error?: string | undefined
  timedOut?: boolean | undefined
  abandoned?: boolean | undefined
  around?: WorkAround<AttemptId> | undefined
}

export function foldWork(
  view: RunView,
  { run, event, attribution }: { run: string; event: WorkEvent; attribution: WorkAttribution<AttemptId> },
) {
  if (event.type === 'work.queued') {
    const around = attribution.queued(event)
    view.work.push({
      run,
      id: event.workId,
      where: event.where,
      ticket: event.ticket,
      kind: event.kind,
      queuedAt: event.at,
      around: around === 'waiting' ? undefined : around,
    })
    return
  }
  const piece = view.work.findLast((w) => w.run === run && w.id === event.workId)
  if (!piece) {
    return
  }
  if (event.type === 'work.start') {
    piece.startedAt = event.at
    return
  }
  Object.assign(piece, { endedAt: event.at, error: event.error, timedOut: event.timedOut })
}

export function abandonOpenWork(view: RunView, { run, at }: { run: string; at: string | undefined }) {
  for (const piece of view.work.filter((w) => w.run === run && w.endedAt === undefined)) {
    piece.endedAt = at ?? piece.queuedAt
    piece.abandoned = true
  }
}

/** The attempt opens: the work that waited for it is its before. */
export function adoptWaitingWork(
  view: RunView,
  { attempt, attribution }: { attempt: Attempt; attribution: WorkAttribution<AttemptId> },
) {
  const ids = new Set(attribution.attemptStarted({ ticket: attempt.ticket, attempt: attempt.id }))
  for (const piece of view.work.filter((w) => w.run === attempt.run && ids.has(w.id))) {
    piece.around = { attempt: attempt.id, side: 'before' }
  }
}

const isLandingOrRelease = (work: Work) => work.kind === 'land' || work.kind === 'release'

const isFeatureWork = (work: Work) => work.ticket === undefined || isLandingOrRelease(work)

const time = (iso: string | undefined) => (iso === undefined ? Number.POSITIVE_INFINITY : Date.parse(iso))

export function workAround(view: RunView, attempt: Attempt): { before: Work[]; after: Work[] } {
  const pieces = view.work.filter((w) => w.run === attempt.run && w.around?.attempt === attempt.id)
  return {
    before: pieces.filter((w) => w.around?.side === 'before'),
    after: pieces.filter((w) => w.around?.side === 'after'),
  }
}

export function inFlight(view: RunView, ticket?: TicketId): Work[] {
  const run = view.runs.at(-1)?.run
  const scoped = (w: Work) => (ticket === undefined ? isFeatureWork(w) : w.ticket === ticket && !isFeatureWork(w))
  return view.work.filter((w) => w.run === run && w.endedAt === undefined && scoped(w))
}

export const spentMs = (work: Work, now: number) =>
  Math.max(0, (work.endedAt === undefined ? now : time(work.endedAt)) - time(work.queuedAt))

interface WorkWording {
  now: number
  format: Format
  t: TFunction
}

export function workTimes(work: Work, { now, format, t }: WorkWording): string {
  const { duration, durationOfMs } = format
  const queued = duration({ from: work.queuedAt, to: work.startedAt }, now)
  if (work.startedAt === undefined) {
    return t('common.work.queued', { queued })
  }
  const running = duration({ from: work.startedAt, to: work.endedAt }, now)
  return queued === durationOfMs(0) ? running : t('common.work.queuedThenRan', { queued, running })
}

export const workLabel = (work: Work, wording: WorkWording) =>
  wording.t('common.work.label', { kind: work.kind, where: work.where, times: workTimes(work, wording) })

export function workResult(work: Work, t: TFunction): { label: string; ko: boolean } {
  if (work.endedAt === undefined) {
    return { label: '…', ko: false }
  }
  if (work.timedOut === true) {
    return { label: t('common.work.timedOut'), ko: true }
  }
  return work.error === undefined && work.abandoned !== true
    ? { label: t('common.work.ok'), ko: false }
    : { label: t('common.work.ko'), ko: true }
}
