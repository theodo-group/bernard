import { Chip, Table } from '@heroui/react'
import type { Subagent } from '#viewer/shared/api.ts'
import { useFormat } from '#viewer/src/format.ts'

export function SubagentsTable({ subagents }: { subagents: Subagent[] }) {
  const { tokens } = useFormat()
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Subagents de la session">
          <Table.Header>
            <Table.Column isRowHeader>Subagent</Table.Column>
            <Table.Column>Tâche</Table.Column>
            <Table.Column>Statut</Table.Column>
            <Table.Column>Tokens</Table.Column>
            <Table.Column>Durée</Table.Column>
            <Table.Column>A écrit</Table.Column>
          </Table.Header>
          <Table.Body>
            {subagents.map((subagent, index) => (
              // The stream gives subagents in launch order, never reordered.
              <Table.Row id={index} key={index}>
                <Table.Cell className="font-mono">{subagent.agent}</Table.Cell>
                <Table.Cell>{subagent.task}</Table.Cell>
                <Table.Cell>
                  <Chip
                    color={
                      subagent.status === 'completed' ? 'success' : subagent.status === 'running' ? 'accent' : 'danger'
                    }
                    size="sm"
                    variant="soft"
                  >
                    {subagent.status}
                  </Chip>
                </Table.Cell>
                <Table.Cell className="tabular-nums">{tokens(subagent.tokens)}</Table.Cell>
                <Table.Cell className="tabular-nums">
                  {subagent.durationMs === undefined ? '' : `${Math.round(subagent.durationMs / 1000)} s`}
                </Table.Cell>
                <Table.Cell className="font-mono text-xs">
                  {subagent.writes.map((file) => file.split('/').at(-1)).join(', ')}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
