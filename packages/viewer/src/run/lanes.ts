import type { LaneTone, TicketStanding } from '@bernard/telemetry/runs/lanes'
import type { TFunction } from 'i18next'

export const isInLane = (paths: string[], { parallelStep, lane }: { parallelStep: string; lane: string }) =>
  paths.some((p) => p.startsWith(`${parallelStep}.${lane}.`) || p === `${parallelStep}.${lane}`)

const labelKeys = {
  running: 'feature.lane.running',
  left: 'feature.lane.left',
  failed: 'feature.lane.failed',
  blocked: 'feature.lane.blocked',
} as const satisfies Record<Exclude<LaneTone, 'waiting' | 'queued'>, string>

export const laneLabel = (lane: TicketStanding, t: TFunction): string => {
  if (lane.tone === 'waiting') {
    return lane.waitingOn === 'answers' ? t('feature.lane.answers') : t('feature.lane.human')
  }
  if (lane.tone === 'queued') {
    return t('feature.lane.queued', { place: lane.place })
  }
  return t(labelKeys[lane.tone])
}

const chipColors = {
  running: 'accent',
  queued: 'default',
  left: 'default',
  failed: 'danger',
  blocked: 'warning',
  waiting: 'warning',
} as const

export const laneChip = (lane: TicketStanding, { live }: { live: boolean }) => ({
  color: chipColors[lane.tone],
  liveDot: lane.tone === 'running' && live,
})
