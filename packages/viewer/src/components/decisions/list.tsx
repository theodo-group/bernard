import type { TFunction } from 'i18next'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FilterBar } from '#viewer/src/components/filters/filter-bar.tsx'
import { type PlacedDecision, STATUS_KEY } from '#viewer/src/run/decisions/decisions.ts'
import {
  type DecisionFilter,
  decisionStatuses,
  isDecisionStatus,
  keptDecisions,
} from '#viewer/src/run/decisions/filter.ts'
import { DecisionSections } from './sections.tsx'

function countOf({ shown, total }: { shown: number; total: number }, t: TFunction) {
  if (shown === 0) {
    return t('decisions.list.noMatch')
  }
  const count = t('decisions.count', { count: shown })
  return shown === total ? count : t('decisions.list.ofTotal', { decisions: count, total })
}

// Unusual: the bar wraps on a narrow drawer, so the sections' sticky titles read its height from a CSS variable.
function measured(bar: HTMLElement | null) {
  if (bar === null) {
    return
  }
  const observer = new ResizeObserver(() =>
    bar.parentElement?.style.setProperty('--filter-height', `${bar.offsetHeight}px`),
  )
  observer.observe(bar)
  return () => observer.disconnect()
}

export function DecisionsList({
  decisions,
  total = decisions.length,
  filter,
  onFilter,
  onClear,
  origin,
  returnTo,
  children,
}: {
  decisions: PlacedDecision[]
  total?: number
  filter: DecisionFilter
  onFilter: (filter: DecisionFilter) => void
  onClear: () => void
  origin: boolean
  returnTo?: string | undefined
  children?: ReactNode
}) {
  const { t } = useTranslation()
  if (total === 0) {
    return <p className="p-4 text-center text-muted text-sm">{t('decisions.none')}</p>
  }
  const { query, statuses } = filter
  const kept = keptDecisions(decisions, { filter, t })
  const filtering = query.trim() !== '' || statuses.length > 0 || decisions.length < total
  return (
    <div className="flex flex-col gap-3">
      <div className="sticky -top-1 z-10 flex flex-col gap-1 bg-overlay py-2" ref={measured}>
        <FilterBar
          filter={{ query, kinds: statuses }}
          kinds={decisionStatuses(decisions, statuses).map(({ status, count }) => ({
            kind: status,
            label: t(STATUS_KEY[status]),
            count,
          }))}
          label={t('decisions.list.search')}
          legend={t('decisions.list.statuses')}
          onClear={filtering ? onClear : undefined}
          onFilter={(next) => onFilter({ query: next.query, statuses: next.kinds.filter(isDecisionStatus) })}
          summary={countOf({ shown: kept.length, total }, t)}
          wrap
        >
          {children}
        </FilterBar>
      </div>
      <DecisionSections decisions={kept} origin={origin} returnTo={returnTo} />
    </div>
  )
}
