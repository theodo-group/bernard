import { Chip, Table } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { FeatureState } from '#viewer/shared/project.ts'
import { NONE, orNone, useFormat, utcDayOf } from '#viewer/src/format.ts'
import { interventionKinds, interventionOf } from '#viewer/src/interventions.ts'
import { Meter } from './charts.tsx'
import { useProject } from './context.tsx'

export const FEATURE_STATE_LABEL = {
  done: 'project.states.done',
  'in progress': 'project.states.inProgress',
  blocked: 'project.states.blocked',
  unfinished: 'project.states.unfinished',
} as const satisfies Record<FeatureState, string>

const STATE_CHIP: Record<FeatureState, 'success' | 'accent' | 'danger' | 'default'> = {
  done: 'success',
  'in progress': 'accent',
  blocked: 'danger',
  unfinished: 'default',
}

export function FeaturesTable() {
  const { t } = useTranslation()
  const { aiCredits, durationOfMs, money } = useFormat()
  const { features, skipped } = useProject()
  return (
    <>
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label={t('project.features.label')} className="whitespace-nowrap">
            <Table.Header>
              <Table.Column isRowHeader>{t('project.features.columns.feature')}</Table.Column>
              <Table.Column>{t('project.features.columns.state')}</Table.Column>
              <Table.Column>{t('project.features.columns.started')}</Table.Column>
              <Table.Column>{t('project.features.columns.lastActivity')}</Table.Column>
              <Table.Column>{t('project.features.columns.tickets')}</Table.Column>
              <Table.Column>{t('project.features.columns.attempts')}</Table.Column>
              <Table.Column>{t('project.features.columns.interventions')}</Table.Column>
              <Table.Column>{t('project.features.columns.timeSpent')}</Table.Column>
              <Table.Column>{t('project.features.columns.cost')}</Table.Column>
            </Table.Header>
            <Table.Body renderEmptyState={() => <p className="text-muted text-sm">{t('project.features.empty')}</p>}>
              {features.map((row) => (
                <Table.Row
                  href={{ to: '/features/$feature', params: { feature: row.feature } }}
                  id={row.feature}
                  key={row.feature}
                >
                  <Table.Cell className="font-mono">{row.feature}</Table.Cell>
                  <Table.Cell>
                    <Chip color={STATE_CHIP[row.state]} size="sm" variant="soft">
                      {t(FEATURE_STATE_LABEL[row.state])}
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
                      <span title={row.interventions.map((intervention) => interventionOf(intervention, t)).join('\n')}>
                        {t('project.features.interventions', {
                          count: row.interventions.length,
                          kinds: interventionKinds(row.interventions, t),
                        })}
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
            {t('project.features.skipped', { count: skipped.length })}
          </summary>
          <Table className="mt-3" variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label={t('project.features.skippedTable')}>
                <Table.Header>
                  <Table.Column isRowHeader>{t('project.features.columns.feature')}</Table.Column>
                  <Table.Column>{t('project.features.why')}</Table.Column>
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
