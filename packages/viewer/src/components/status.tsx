import type { RunStatus } from '@bernard/telemetry/runs/summary'
import { Chip } from '@heroui/react'
import type { AttemptStatus } from '#viewer/src/run/derive.ts'
import { Watch } from './bernard/peek.tsx'
import type { Tone } from './tone.ts'

export type Status = AttemptStatus | RunStatus

export const STATUS: Record<Status, { label: string; tone: Tone; symbol: string }> = {
  preparing: { label: 'préparation', tone: 'accent', symbol: '…' },
  running: { label: 'en cours', tone: 'accent', symbol: '…' },
  passed: { label: 'passé', tone: 'success', symbol: '✓' },
  failed: { label: 'échoué', tone: 'danger', symbol: '✗' },
  blocked: { label: 'bloqué', tone: 'warning', symbol: '⏸' },
  crashed: { label: 'crash', tone: 'danger', symbol: '⚡' },
  done: { label: 'livré', tone: 'success', symbol: '✓' },
  stalled: { label: 'à l’arrêt', tone: 'danger', symbol: '■' },
  interrupted: { label: 'interrompu', tone: 'default', symbol: '■' },
}

/** Bernard's eyes, glancing aside while something goes on. */
export const LiveDot = () => <Watch className="h-2 w-4" />

export function StatusChip({ status, label, live }: { status: Status; label?: string; live?: boolean }) {
  const { tone, label: fallback } = STATUS[status]
  return (
    <Chip color={tone} size="sm" variant="soft">
      {live && <LiveDot />}
      <Chip.Label>{label ?? fallback}</Chip.Label>
    </Chip>
  )
}
