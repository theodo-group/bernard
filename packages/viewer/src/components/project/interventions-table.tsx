import { Table } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import { NONE, utcMinuteOf } from '#viewer/src/format.ts'
import { interventionLabel } from '#viewer/src/interventions.ts'
import { useProject } from './context.tsx'

export function InterventionsTable() {
  const { t } = useTranslation()
  const { list } = useProject().interventions
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={t('project.interventions.table.label')} className="whitespace-nowrap">
          <Table.Header>
            <Table.Column>{t('project.interventions.table.date')}</Table.Column>
            <Table.Column isRowHeader>{t('project.interventions.table.intervention')}</Table.Column>
            <Table.Column>{t('project.interventions.table.step')}</Table.Column>
            <Table.Column>{t('project.interventions.table.ticket')}</Table.Column>
            <Table.Column>{t('project.interventions.table.feature')}</Table.Column>
            <Table.Column>{t('project.interventions.table.trackerKey')}</Table.Column>
            <Table.Column>{t('project.interventions.table.title')}</Table.Column>
            <Table.Column>{t('project.interventions.table.version')}</Table.Column>
          </Table.Header>
          <Table.Body
            renderEmptyState={() => <p className="text-muted text-sm">{t('project.interventions.table.empty')}</p>}
          >
            {list.map((row, index) => (
              // Two interventions can share all their properties: the list keeps their order.
              <Table.Row href={{ to: '/features/$feature', params: { feature: row.feature } }} id={index} key={index}>
                <Table.Cell className="tabular-nums">{utcMinuteOf(row.at)}</Table.Cell>
                <Table.Cell className="font-medium">{interventionLabel(row.event, t)}</Table.Cell>
                <Table.Cell className="font-mono">{row.step ?? t('common.unknown')}</Table.Cell>
                <Table.Cell className="font-mono">{row.ticket ?? NONE}</Table.Cell>
                <Table.Cell className="font-mono">{row.feature}</Table.Cell>
                <Table.Cell className="font-mono">{row.trackerKey ?? NONE}</Table.Cell>
                <Table.Cell>{row.title ?? NONE}</Table.Cell>
                <Table.Cell className="font-mono">{row.version}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
