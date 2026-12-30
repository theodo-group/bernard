import { Chip, Table } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { Subagent } from '#viewer/shared/api.ts'
import { useFormat } from '#viewer/src/format.ts'

export function SubagentsTable({ subagents }: { subagents: Subagent[] }) {
  const { t } = useTranslation()
  const { tokens } = useFormat()
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={t('attempt.subagents.table')}>
          <Table.Header>
            <Table.Column isRowHeader>{t('attempt.subagents.columns.subagent')}</Table.Column>
            <Table.Column>{t('attempt.subagents.columns.task')}</Table.Column>
            <Table.Column>{t('attempt.subagents.columns.status')}</Table.Column>
            <Table.Column>{t('attempt.subagents.columns.tokens')}</Table.Column>
            <Table.Column>{t('attempt.subagents.columns.duration')}</Table.Column>
            <Table.Column>{t('attempt.subagents.columns.wrote')}</Table.Column>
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
                  {subagent.durationMs === undefined
                    ? ''
                    : t('common.units.seconds', { seconds: Math.round(subagent.durationMs / 1000) })}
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
