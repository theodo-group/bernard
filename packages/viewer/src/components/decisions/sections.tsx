import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { LaneBadge } from '#viewer/src/components/graph/pipeline.tsx'
import { answerOf, type PlacedDecision, questionOf, statusOf, whyOf } from '#viewer/src/run/decisions/decisions.ts'
import { decisionSections } from '#viewer/src/run/decisions/filter.ts'
import { DecisionStatusChip } from './status.tsx'

/** Where decisions were taken: the ticket, then the step and its attempt, which open that attempt. */
function Origin({ placed }: { placed: PlacedDecision }) {
  const { ticket, step, attempt, from } = placed
  const place = attempt === undefined ? step : `${step} #${attempt}`
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm wrap-anywhere">
      <LaneBadge>{ticket ?? 'feature'}</LaneBadge>
      {from === undefined ? (
        <span className="font-mono">{place}</span>
      ) : (
        <Link
          className="font-mono text-accent-soft-foreground underline decoration-1 underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-focus"
          resetScroll={false}
          search={(previous) => ({ ...previous, attempt: from })}
          to="."
        >
          {place}
        </Link>
      )}
    </span>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-muted">{label}</dt>
      <dd className="whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

function DecisionCard({ placed }: { placed: PlacedDecision }) {
  const { decision } = placed
  const answer = answerOf(placed)
  const why = whyOf(placed)
  const { choice, options = [] } = decision.kind === 'agent' ? decision : {}
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-separator bg-surface p-3 text-sm wrap-anywhere">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-medium">{questionOf(placed)}</p>
        <DecisionStatusChip status={statusOf(placed)} />
      </div>
      <dl className="flex flex-col gap-1.5">
        {answer !== undefined && (
          <Fact label="Réponse">
            <span className="font-medium">{answer}</span>
          </Fact>
        )}
        {choice !== undefined && choice !== answer && <Fact label="Choix de l’agent">{choice}</Fact>}
        {why !== undefined && <Fact label="Pourquoi">{why}</Fact>}
        {options.length > 0 && (
          <Fact label="Autres options">
            <ul>
              {options.map((option) => (
                <li key={option}>{option}</li>
              ))}
            </ul>
          </Fact>
        )}
      </dl>
    </li>
  )
}

function DecisionCards({ decisions }: { decisions: PlacedDecision[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {decisions.map((placed, index) => (
        // The decisions keep the order the run took them in.
        <DecisionCard key={index} placed={placed} />
      ))}
    </ul>
  )
}

/** Decisions as cards, under the attempt that took them when `origin` asks for it. */
export function DecisionSections({ decisions, origin }: { decisions: PlacedDecision[]; origin: boolean }) {
  if (!origin) {
    return <DecisionCards decisions={decisions} />
  }
  return (
    <div className="flex flex-col gap-6">
      {decisionSections(decisions).map(({ key, first, decisions: taken }) => (
        <section className="flex flex-col gap-2" key={key}>
          <h3 className="flex items-center justify-between gap-3">
            <Origin placed={first} />
            <span className="shrink-0 text-muted text-xs tabular-nums">
              {taken.length} {taken.length === 1 ? 'décision' : 'décisions'}
            </span>
          </h3>
          <DecisionCards decisions={taken} />
        </section>
      ))}
    </div>
  )
}
