import type { LaneTone, TicketStanding } from '@bernard/telemetry/runs/lanes'

export const isInLane = (paths: string[], { parallelStep, lane }: { parallelStep: string; lane: string }) =>
  paths.some((p) => p.startsWith(`${parallelStep}.${lane}.`) || p === `${parallelStep}.${lane}`)

const labels = {
  running: 'en cours',
  left: 'laissé par le run arrêté',
  failed: 'en échec, attend un RETRY',
  blocked: 'bloqué',
} as const satisfies Record<Exclude<LaneTone, 'waiting'>, string>

export const laneLabel = (lane: TicketStanding): string => {
  if (lane.tone === 'waiting') {
    return lane.waitingOn === 'answers' ? 'question ouverte' : 'attend un humain'
  }
  return labels[lane.tone]
}

const chipColors = {
  running: 'accent',
  left: 'default',
  failed: 'danger',
  blocked: 'warning',
  waiting: 'warning',
} as const

export const laneChip = (lane: TicketStanding, { live }: { live: boolean }) => ({
  color: chipColors[lane.tone],
  liveDot: lane.tone === 'running' && live,
})
