import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { pipelineLabel } from './pipeline-label.ts'

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-muted text-[11px] uppercase tracking-wider">{label}</dt>
      <dd className="font-semibold text-lg tabular-nums leading-tight">{children}</dd>
    </div>
  )
}

export function PipelineStat({ name }: { name: string | undefined }) {
  const { t } = useTranslation()
  return <Stat label={t('common.pipeline')}>{pipelineLabel(name)}</Stat>
}
