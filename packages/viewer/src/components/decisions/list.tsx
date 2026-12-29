import type { ReactNode } from 'react'
import { FilterBar } from '#viewer/src/components/filters/filter-bar.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import {
  type DecisionFilter,
  decisionStatuses,
  isDecisionStatus,
  keptDecisions,
  STATUS_LABEL,
} from '#viewer/src/run/decisions/filter.ts'
import { DecisionSections } from './sections.tsx'

function countOf({ shown, total }: { shown: number; total: number }) {
  if (shown === 0) {
    return 'Aucune décision pour ces filtres.'
  }
  const count = `${shown} ${shown === 1 ? 'décision' : 'décisions'}`
  return shown === total ? count : `${count} sur ${total}`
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
  if (total === 0) {
    return <p className="p-4 text-center text-muted text-sm">Aucune décision.</p>
  }
  const { query, statuses } = filter
  const kept = keptDecisions(decisions, filter)
  const filtering = query.trim() !== '' || statuses.length > 0 || decisions.length < total
  return (
    <div className="flex flex-col gap-3">
      <div className="sticky -top-1 z-10 flex flex-col gap-1 bg-overlay py-2" ref={measured}>
        <FilterBar
          filter={{ query, kinds: statuses }}
          kinds={decisionStatuses(decisions, statuses).map(({ status, count }) => ({
            kind: status,
            label: STATUS_LABEL[status],
            count,
          }))}
          label="Chercher dans les décisions"
          legend="Statuts"
          onClear={filtering ? onClear : undefined}
          onFilter={(next) => onFilter({ query: next.query, statuses: next.kinds.filter(isDecisionStatus) })}
          summary={countOf({ shown: kept.length, total })}
          wrap
        >
          {children}
        </FilterBar>
      </div>
      <DecisionSections decisions={kept} origin={origin} returnTo={returnTo} />
    </div>
  )
}
