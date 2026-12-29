import type { ReactNode } from 'react'
import { FilterBar } from '#viewer/src/components/filters/filter-bar.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { type DecisionFilter, decisionStatuses, keptDecisions } from '#viewer/src/run/decisions/filter.ts'
import { DecisionSections } from './sections.tsx'
import { DECISION_STATUS } from './status.tsx'

const countOf = ({ shown, total }: { shown: number; total: number }) =>
  shown === 0 ? 'Aucune décision pour ces filtres.' : `${shown} ${shown === 1 ? 'décision' : 'décisions'} sur ${total}`

/** Decisions under a filter bar: `total` counts them before `children`, a filter of its own, narrowed them. */
export function DecisionsList({
  decisions,
  total = decisions.length,
  filter,
  onFilter,
  onClear,
  origin,
  children,
}: {
  decisions: PlacedDecision[]
  total?: number
  filter: DecisionFilter
  onFilter: (filter: DecisionFilter) => void
  onClear: () => void
  origin: boolean
  children?: ReactNode
}) {
  const kept = keptDecisions(decisions, filter)
  const filtering = filter.query.trim() !== '' || filter.kinds.length > 0 || decisions.length < total
  return (
    <div className="flex flex-col gap-3">
      {total > 0 && (
        <div className="sticky -top-1 z-10 flex flex-col gap-2 bg-overlay py-2">
          <FilterBar
            filter={filter}
            kinds={decisionStatuses(decisions).map(({ key, count }) => ({
              kind: key,
              label: DECISION_STATUS[key].label,
              count,
            }))}
            label="Chercher dans les décisions"
            legend="Statuts"
            onClear={onClear}
            onFilter={onFilter}
            summary={filtering ? countOf({ shown: kept.length, total }) : undefined}
          >
            {children}
          </FilterBar>
        </div>
      )}
      {kept.length === 0 ? (
        <p className="p-4 text-center text-muted text-sm">
          {total === 0 ? 'Aucune décision.' : 'Aucune décision pour ces filtres.'}
        </p>
      ) : (
        <DecisionSections decisions={kept} origin={origin} />
      )}
    </div>
  )
}
