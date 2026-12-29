import { pairResults, parseLogLine } from '@bernard/telemetry/log-line'
import { useMemo } from 'react'
import { FilterBar } from '#viewer/src/components/filters/filter-bar.tsx'
import { LiveDot } from '#viewer/src/components/status.tsx'
import { isFiltering, isShown, type LogFilter, logKinds, NO_FILTER } from '#viewer/src/run/log-filter.ts'
import { AttemptLog } from './log.tsx'

function countOf({ shown, total }: { shown: number; total: number }) {
  if (shown === 0) {
    return 'Aucune ligne pour ces filtres.'
  }
  return `${shown} ${shown === 1 ? 'ligne' : 'lignes'} sur ${total}`
}

export function LogPanel({
  items,
  running,
  filter,
  onFilter,
}: {
  items: string[]
  running: boolean
  filter: LogFilter
  onFilter: (filter: LogFilter) => void
}) {
  const paired = useMemo(() => pairResults(items.map(parseLogLine)), [items])
  const lines = useMemo(() => paired.filter((line) => line !== null), [paired])
  const filtering = isFiltering(filter)
  const shown = filtering ? lines.filter((line) => isShown(line, filter)).length : lines.length
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-separator bg-surface-secondary p-4 font-mono text-xs leading-relaxed">
        <p className="flex items-center gap-2 text-muted">
          {running && <LiveDot />}
          {running ? 'En attente des premières lignes de la session…' : 'Aucune ligne dans le log de cette session.'}
        </p>
      </div>
    )
  }
  return (
    <div className="rounded-xl border border-separator bg-surface-secondary font-mono text-xs leading-relaxed">
      <div className="sticky -top-1 z-10 flex flex-col gap-2 rounded-t-xl border-separator border-b bg-surface-secondary p-3">
        <FilterBar
          filter={filter}
          kinds={logKinds(lines).map((one) => ({ ...one, label: one.kind }))}
          label="Chercher dans le log"
          legend="Types de lignes"
          onClear={filtering ? () => onFilter(NO_FILTER) : undefined}
          onFilter={onFilter}
          summary={filtering ? countOf({ shown, total: lines.length }) : undefined}
        />
      </div>
      <div className="p-4">
        <AttemptLog filter={filter} lines={paired} />
      </div>
    </div>
  )
}
