import { Table } from '@heroui/react'
import { NONE, utcMinuteOf } from '#viewer/src/format.ts'
import { interventionLabel } from '#viewer/src/interventions.ts'
import { useProject } from './context.tsx'

export function InterventionsTable() {
  const { list } = useProject().interventions
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Interventions" className="whitespace-nowrap">
          <Table.Header>
            <Table.Column>Date (UTC)</Table.Column>
            <Table.Column isRowHeader>Intervention</Table.Column>
            <Table.Column>Step</Table.Column>
            <Table.Column>Ticket</Table.Column>
            <Table.Column>Feature</Table.Column>
            <Table.Column>Tracker key</Table.Column>
            <Table.Column>Title</Table.Column>
            <Table.Column>Factory version</Table.Column>
          </Table.Header>
          <Table.Body
            renderEmptyState={() => <p className="text-muted text-sm">No human intervention for these filters.</p>}
          >
            {list.map((row, index) => (
              // Two interventions can share all their properties: the list keeps their order.
              <Table.Row href={{ to: '/features/$feature', params: { feature: row.feature } }} id={index} key={index}>
                <Table.Cell className="tabular-nums">{utcMinuteOf(row.at)}</Table.Cell>
                <Table.Cell className="font-medium">{interventionLabel(row.event)}</Table.Cell>
                <Table.Cell className="font-mono">{row.step ?? 'unknown'}</Table.Cell>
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
