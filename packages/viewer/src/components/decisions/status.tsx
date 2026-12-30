import { Chip } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { Tone } from '#viewer/src/components/tone.ts'
import type { DecisionStatus } from '#viewer/src/run/decisions/decisions.ts'
import { STATUS_KEY } from '#viewer/src/run/decisions/decisions.ts'

const TONE: Record<DecisionStatus, Tone> = {
  awaiting: 'warning',
  'taken-alone': 'default',
  confirmed: 'success',
  changed: 'accent',
  'open-question': 'default',
  'auto-approval': 'success',
}

export function DecisionStatusChip({ status }: { status: DecisionStatus }) {
  const { t } = useTranslation()
  return (
    <Chip className="whitespace-nowrap" color={TONE[status]} size="sm" variant="soft">
      {t(STATUS_KEY[status])}
    </Chip>
  )
}
