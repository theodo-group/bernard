import { useState } from 'react'
import { trendOf } from '#viewer/src/interventions.ts'
import { ChartCard, Columns, Picker } from './charts.tsx'
import { useProject } from './context.tsx'

const GRANULARITIES = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
] as const

export function InterventionsTrend() {
  const { trend } = useProject().interventions
  const [granularity, setGranularity] = useState<(typeof GRANULARITIES)[number]['id']>('week')
  return (
    <ChartCard
      action={
        <Picker label="Granularity" onSelect={setGranularity} options={[...GRANULARITIES]} selected={granularity} />
      }
      subtitle="Human interventions over time, for the step and use case the filters keep"
      title="Interventions over time"
    >
      <Columns
        empty="No human intervention for these filters."
        rows={trendOf(trend[granularity]).map(({ period, interventions }) => ({ label: period, value: interventions }))}
      />
    </ChartCard>
  )
}
