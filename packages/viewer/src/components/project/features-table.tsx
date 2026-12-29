import { Chip, Table } from '@heroui/react'
import type { FeatureState } from '#viewer/shared/project.ts'
import { NONE, orNone, useFormat, utcDayOf } from '#viewer/src/format.ts'
import { interventionKinds, interventionOf } from '#viewer/src/interventions.ts'
import { Meter } from './charts.tsx'
import { useProject } from './context.tsx'

const STATE_CHIP: Record<FeatureState, 'success' | 'accent' | 'danger' | 'default'> = {
  done: 'success',
  'in progress': 'accent',
  blocked: 'danger',
  unfinished: 'default',
}

export function FeaturesTable() {
  const { aiCredits, durationOfMs, money } = useFormat()
  const { features, skipped } = useProject()
  return (
    <>
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label="Features" className="whitespace-nowrap">
            <Table.Header>
              <Table.Column isRowHeader>Feature</Table.Column>
              <Table.Column>State</Table.Column>
              <Table.Column>Started</Table.Column>
              <Table.Column>Last activity</Table.Column>
              <Table.Column>Tickets</Table.Column>
              <Table.Column>Attempts</Table.Column>
              <Table.Column>Human interventions</Table.Column>
              <Table.Column>Time spent</Table.Column>
              <Table.Column>Cost</Table.Column>
            </Table.Header>
            <Table.Body renderEmptyState={() => <p className="text-muted text-sm">No feature for these filters.</p>}>
              {features.map((row) => (
                <Table.Row
                  href={{ to: '/features/$feature', params: { feature: row.feature } }}
                  id={row.feature}
                  key={row.feature}
                >
                  <Table.Cell className="font-mono">{row.feature}</Table.Cell>
                  <Table.Cell>
                    <Chip color={STATE_CHIP[row.state]} size="sm" variant="soft">
                      {row.state}
                    </Chip>
                  </Table.Cell>
                  <Table.Cell>{utcDayOf(row.startedAt)}</Table.Cell>
                  <Table.Cell>{utcDayOf(row.lastActivity)}</Table.Cell>
                  <Table.Cell>
                    <span className="flex items-center gap-2 tabular-nums">
                      {row.ticketsDone} / {row.ticketsTotal}
                      <Meter
                        bar="bg-success"
                        className="w-14"
                        rate={row.ticketsTotal === 0 ? 0 : row.ticketsDone / row.ticketsTotal}
                      />
                    </span>
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">{row.attempts}</Table.Cell>
                  <Table.Cell className="min-w-28 whitespace-normal">
                    {row.interventions.length === 0 ? (
                      NONE
                    ) : (
                      <span title={row.interventions.map(interventionOf).join('\n')}>
                        {row.interventions.length} · {interventionKinds(row.interventions)}
                      </span>
                    )}
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">
                    {row.durationMs === 0 ? NONE : durationOfMs(row.durationMs)}
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">
                    {orNone([money(row.costUsd), aiCredits(row.aiCredits)].filter(Boolean).join(' · '))}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
      {skipped.length > 0 && (
        <details className="rounded-xl border border-separator px-4 py-3 text-sm">
          <summary className="cursor-pointer text-muted">
            {skipped.length === 1 ? '1 feature' : `${skipped.length} features`} left out: their records could not be
            read
          </summary>
          <Table className="mt-3" variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label="Features left out">
                <Table.Header>
                  <Table.Column isRowHeader>Feature</Table.Column>
                  <Table.Column>Why</Table.Column>
                </Table.Header>
                <Table.Body>
                  {skipped.map(({ feature, reason }) => (
                    <Table.Row id={feature} key={feature}>
                      <Table.Cell className="font-mono">{feature}</Table.Cell>
                      <Table.Cell className="whitespace-normal break-words">{reason}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </details>
      )}
    </>
  )
}
