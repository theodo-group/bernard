import type { RunStatus } from '@bernard/telemetry/runs/summary'
import { Chip } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { AttemptStatus } from '#viewer/src/run/derive.ts'
import { Watch } from './bernard/peek.tsx'
import type { Tone } from './tone.ts'

export type Status = AttemptStatus | RunStatus

export const STATUS = {
  preparing: { labelKey: 'common.status.preparing', tone: 'accent', symbol: '…' },
  running: { labelKey: 'common.status.running', tone: 'accent', symbol: '…' },
  passed: { labelKey: 'common.status.passed', tone: 'success', symbol: '✓' },
  failed: { labelKey: 'common.status.failed', tone: 'danger', symbol: '✗' },
  blocked: { labelKey: 'common.status.blocked', tone: 'warning', symbol: '⏸' },
  crashed: { labelKey: 'common.status.crashed', tone: 'danger', symbol: '⚡' },
  done: { labelKey: 'common.status.done', tone: 'success', symbol: '✓' },
  stalled: { labelKey: 'common.status.stalled', tone: 'danger', symbol: '■' },
  interrupted: { labelKey: 'common.status.interrupted', tone: 'default', symbol: '■' },
} as const satisfies Record<Status, { labelKey: `common.status.${Status}`; tone: Tone; symbol: string }>

/** Bernard's eyes, glancing aside while something goes on. */
export const LiveDot = () => <Watch className="h-2 w-4" />

export function StatusChip({ status, label, live }: { status: Status; label?: string; live?: boolean }) {
  const { t } = useTranslation()
  const { tone, labelKey } = STATUS[status]
  return (
    <Chip color={tone} size="sm" variant="soft">
      {live && <LiveDot />}
      <Chip.Label>{label ?? t(labelKey)}</Chip.Label>
    </Chip>
  )
}
