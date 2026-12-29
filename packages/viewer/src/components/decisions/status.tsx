import { Chip } from '@heroui/react'
import type { Tone } from '#viewer/src/components/tone.ts'
import type { DecisionStatus } from '#viewer/src/run/decisions/decisions.ts'
import { STATUS_LABEL } from '#viewer/src/run/decisions/filter.ts'

const TONE: Record<DecisionStatus, Tone> = {
  awaiting: 'warning',
  'taken-alone': 'default',
  confirmed: 'success',
  changed: 'accent',
  'open-question': 'default',
  'auto-approval': 'success',
}

export function DecisionStatusChip({ status }: { status: DecisionStatus }) {
  return (
    <Chip className="whitespace-nowrap" color={TONE[status]} size="sm" variant="soft">
      {STATUS_LABEL[status]}
    </Chip>
  )
}
