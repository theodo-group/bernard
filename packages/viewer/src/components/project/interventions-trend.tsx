import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { trendOf } from '#viewer/src/interventions.ts'
import { ChartCard, Columns, Picker } from './charts.tsx'
import { useProject } from './context.tsx'

const GRANULARITIES = [
  { id: 'week', label: 'project.interventions.trend.week' },
  { id: 'month', label: 'project.interventions.trend.month' },
] as const

export function InterventionsTrend() {
  const { t } = useTranslation()
  const { trend } = useProject().interventions
  const [granularity, setGranularity] = useState<(typeof GRANULARITIES)[number]['id']>('week')
  return (
    <ChartCard
      action={
        <Picker
          label={t('project.interventions.trend.granularity')}
          onSelect={setGranularity}
          options={GRANULARITIES.map(({ id, label }) => ({ id, label: t(label) }))}
          selected={granularity}
        />
      }
      subtitle={t('project.interventions.trend.subtitle')}
      title={t('project.interventions.trend.title')}
    >
      <Columns
        empty={t('project.interventions.trend.empty')}
        rows={trendOf(trend[granularity]).map(({ period, interventions }) => ({ label: period, value: interventions }))}
      />
    </ChartCard>
  )
}
