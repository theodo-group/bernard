import { slowOf } from '@bernard/telemetry/runs/slow'
import type { ActorSummary } from '@bernard/telemetry/runs/summary'
import { Chip, Tooltip } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '#viewer/src/format.ts'

const minutes = (ms: number) => Math.round(ms / 60_000)

export function SlowBadge({ attempt, now }: { attempt: NonNullable<ActorSummary['attempt']>; now: number }) {
  const { durationOfMs } = useFormat()
  const { t } = useTranslation()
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
          <Chip.Label>
            {t('common.slow.badge', { elapsed: minutes(elapsedMs), usual: minutes(baseline.medianMs) })}
          </Chip.Label>
        </Chip>
      </Tooltip.Trigger>
      <Tooltip.Content>
        {t('common.slow.baseline', {
          median: durationOfMs(baseline.medianMs),
          p90: durationOfMs(baseline.p90Ms),
          count: baseline.samples,
        })}
      </Tooltip.Content>
    </Tooltip>
  )
}
