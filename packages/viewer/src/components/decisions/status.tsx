import { Chip } from '@heroui/react'
import type { Tone } from '#viewer/src/components/tone.ts'
import type { DecisionStatus } from '#viewer/src/run/decisions/decisions.ts'

export const DECISION_STATUS: Record<DecisionStatus, { label: string; tone: Tone }> = {
  awaiting: { label: 'en attente', tone: 'warning' },
  'taken-alone': { label: 'prise seule', tone: 'default' },
  confirmed: { label: 'confirmée', tone: 'success' },
  changed: { label: 'changée', tone: 'accent' },
  'open-question': { label: 'posée', tone: 'default' },
  'auto-approval': { label: 'approuvée sans humain', tone: 'success' },
}

export function DecisionStatusChip({ status }: { status: DecisionStatus }) {
  const { label, tone } = DECISION_STATUS[status]
  return (
    <Chip className="whitespace-nowrap" color={tone} size="sm" variant="soft">
      {label}
    </Chip>
  )
}
