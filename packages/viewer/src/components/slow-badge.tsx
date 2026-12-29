import { slowOf } from '@bernard/telemetry/runs/slow'
import type { ActorSummary } from '@bernard/telemetry/runs/summary'
import { Chip, Tooltip } from '@heroui/react'
import { useFormat } from '#viewer/src/format.ts'

const minutes = (ms: number) => Math.round(ms / 60_000)

export function SlowBadge({ attempt, now }: { attempt: NonNullable<ActorSummary['attempt']>; now: number }) {
  const { durationOfMs } = useFormat()
  const { baseline, rejoined } = attempt
  const elapsedMs = now - new Date(attempt.startedAt).getTime()
  const slow = baseline && slowOf({ elapsedMs, baseline })
  if (rejoined || !baseline || !slow) {
    return null
  }
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger className="shrink-0">
        <Chip color={slow === 'alarm' ? 'danger' : 'warning'} size="sm" variant="soft">
          <Chip.Label>{`lent · ${minutes(elapsedMs)} min (habituel ${minutes(baseline.medianMs)})`}</Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content>
        médiane {durationOfMs(baseline.medianMs)} · p90 {durationOfMs(baseline.p90Ms)} · {baseline.samples} tentatives
        réussies
      </Tooltip.Content>
    </Tooltip>
  )
}
