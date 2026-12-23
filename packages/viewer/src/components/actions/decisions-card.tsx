import { ActorRef } from '@bernard/contracts/actor-ref'
import { Card, Chip } from '@heroui/react'
import type { Tone } from '#viewer/src/components/tone.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { type DecisionGroup, decisionGroups, type RunDecision } from '#viewer/src/run/decisions.ts'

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

const placeOf = ({ ticket, step, attempt }: DecisionGroup) =>
  [
    ticket === undefined ? ActorRef.nameOf(ticket) : ActorRef.labelOf(ticket),
    step,
    attempt !== undefined && `tentative ${attempt}`,
  ]
    .filter(Boolean)
    .join(' · ')

function Decision({ decision }: { decision: RunDecision }) {
  const { label, tone } = BADGE[badgeOf(decision)]
  return (
    <li className="flex flex-col gap-0.5 border-separator border-b py-2 text-sm wrap-anywhere last:border-b-0">
      <div className="flex items-start justify-between gap-2">
        <span>{decision.kind === 'auto-approval' ? decision.detail : decision.question}</span>
        <Chip color={tone} size="sm" variant="soft">
          {label}
        </Chip>
      </div>
      {decision.kind === 'agent' && (
        <>
          <span className="text-xs">
            {decision.answer === undefined ? 'Choix' : 'Choix de l’agent'} : <b>{decision.choice}</b>
            {decision.answer !== undefined && (
              <>
                {' · Réponse : '}
                <b>{decision.answer}</b>
              </>
            )}
          </span>
          <span className="text-muted text-xs leading-relaxed">{decision.why}</span>
        </>
      )}
    </li>
  )
}

export function DecisionsCard() {
  const groups = decisionGroups(useRun().view)
  return (
    <Card>
      <Card.Header>
        <Card.Title>Décisions</Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {groups.length === 0 && <p className="text-muted text-sm italic">Aucune décision dans ce run.</p>}
        {groups.map((group) => (
          <section aria-label={placeOf(group)} key={placeOf(group)}>
            <h3 className="font-mono text-muted text-xs">{placeOf(group)}</h3>
            <ul className="flex flex-col">
              {group.decisions.map((decision, index) => (
                <Decision decision={decision} key={'id' in decision ? decision.id : `${decision.kind}-${index}`} />
              ))}
            </ul>
          </section>
        ))}
      </Card.Content>
    </Card>
  )
}
