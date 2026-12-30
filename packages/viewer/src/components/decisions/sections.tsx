import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LaneBadge } from '#viewer/src/components/graph/pipeline.tsx'
import { answerOf, type PlacedDecision, questionOf, statusOf, whyOf } from '#viewer/src/run/decisions/decisions.ts'
import { decisionSections, placeLabel } from '#viewer/src/run/decisions/scope.ts'
import { DecisionStatusChip } from './status.tsx'

function Origin({ placed, returned }: { placed: PlacedDecision; returned: boolean }) {
  const { t } = useTranslation()
  const { ticket, from } = placed
  const place = placeLabel(placed)
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (returned) {
      link.current?.scrollIntoView({ block: 'center' })
      link.current?.focus({ preventScroll: true })
    }
  }, [returned])
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm wrap-anywhere">
      <LaneBadge>{ticket ?? t('common.lane.feature')}</LaneBadge>
      {from === undefined ? (
        <span className="font-mono">{place}</span>
      ) : (
        <Link
          className="font-mono text-accent-soft-foreground underline decoration-1 underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-focus"
          ref={link}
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
  const { t } = useTranslation()
  const { decision } = placed
  const answer = answerOf(placed, t)
  const why = whyOf(placed)
  const { choice, options = [] } = decision.kind === 'agent' ? decision : {}
  const changed = choice !== undefined && choice !== answer
  const others = options.filter((option) => option !== answer)
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-separator bg-surface p-3 text-sm wrap-anywhere">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-medium">{questionOf(placed, t)}</p>
        <DecisionStatusChip status={statusOf(placed)} />
      </div>
      <dl className="flex flex-col gap-1.5">
        {answer !== undefined && (
          <Fact label={t('decisions.card.answer')}>
            <span className="font-medium">{answer}</span>
          </Fact>
        )}
        {changed && <Fact label={t('decisions.card.agentChoice')}>{choice}</Fact>}
        {why !== undefined && (
          <Fact label={changed ? t('decisions.card.whyThisChoice') : t('decisions.card.why')}>{why}</Fact>
        )}
        {others.length > 0 && (
          <Fact label={t('decisions.card.otherOptions')}>
            <ul>
              {others.map((option) => (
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

export function DecisionSections({
  decisions,
  origin,
  returnTo,
}: {
  decisions: PlacedDecision[]
  origin: boolean
  returnTo: string | undefined
}) {
  const { t } = useTranslation()
  if (!origin) {
    return <DecisionCards decisions={decisions} />
  }
  return (
    <div className="flex flex-col gap-6">
      {decisionSections(decisions).map(({ key, first, decisions: taken }) => (
        <section className="flex flex-col gap-2" key={key}>
          <h3 className="sticky top-[calc(var(--filter-height,0px)-0.25rem)] z-[5] flex items-center justify-between gap-3 bg-overlay py-1">
            <Origin placed={first} returned={returnTo !== undefined && first.from === returnTo} />
            <span className="shrink-0 text-muted text-xs tabular-nums">
              {t('decisions.count', { count: taken.length })}
            </span>
          </h3>
          <DecisionCards decisions={taken} />
        </section>
      ))}
    </div>
  )
}
