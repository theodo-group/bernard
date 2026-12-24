import { Chip, Table } from '@heroui/react'
import type { Tone } from '#viewer/src/components/tone.ts'
import { NONE } from '#viewer/src/format.ts'
import { answerOf, type PlacedDecision, questionOf, type RunDecision, whyOf } from '#viewer/src/run/decisions.ts'

type Badge = Extract<RunDecision, { kind: 'agent' }>['status'] | Exclude<RunDecision['kind'], 'agent'>

const BADGE: Record<Badge, { label: string; tone: Tone }> = {
  awaiting: { label: 'en attente', tone: 'warning' },
  'taken-alone': { label: 'prise seule', tone: 'default' },
  confirmed: { label: 'confirmée', tone: 'success' },
  changed: { label: 'changée', tone: 'accent' },
  'open-question': { label: 'posée', tone: 'default' },
  'auto-approval': { label: 'approuvée sans humain', tone: 'success' },
}

const badgeOf = (decision: RunDecision): Badge => (decision.kind === 'agent' ? decision.status : decision.kind)

function StatusBadge({ decision }: { decision: RunDecision }) {
  const { label, tone } = BADGE[badgeOf(decision)]
  return (
    <Chip className="whitespace-nowrap" color={tone} size="sm" variant="soft">
      {label}
    </Chip>
  )
}

export function DecisionsTable({ decisions }: { decisions: PlacedDecision[] }) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Décisions" className="min-w-3xl">
          <Table.Header>
            <Table.Column isRowHeader>Question</Table.Column>
            <Table.Column>Réponse</Table.Column>
            <Table.Column>Pourquoi</Table.Column>
            <Table.Column>Statut</Table.Column>
            <Table.Column>Ticket</Table.Column>
            <Table.Column>Étape</Table.Column>
          </Table.Header>
          <Table.Body renderEmptyState={() => <p className="text-muted text-sm">Aucune décision.</p>}>
            {decisions.map((placed, index) => {
              const { ticket, step, attempt, decision } = placed
              // The decisions keep the order the run took them in.
              return (
                <Table.Row id={index} key={index}>
                  <Table.Cell className="font-medium">{questionOf(placed)}</Table.Cell>
                  <Table.Cell>
                    {answerOf(placed) ?? NONE}
                    {decision.kind === 'agent' && decision.answer !== undefined && (
                      <span className="block text-muted text-xs">Choix de l’agent : {decision.choice}</span>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-muted">{whyOf(placed) ?? NONE}</Table.Cell>
                  <Table.Cell>
                    <StatusBadge decision={decision} />
                  </Table.Cell>
                  <Table.Cell className="font-mono">{ticket ?? NONE}</Table.Cell>
                  <Table.Cell className="whitespace-nowrap font-mono">
                    {step}
                    {attempt !== undefined && ` #${attempt}`}
                  </Table.Cell>
                </Table.Row>
              )
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
