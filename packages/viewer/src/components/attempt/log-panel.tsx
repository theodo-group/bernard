import { pairResults, parseLogLine } from '@bernard/telemetry/log-line'
import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { FilterBar } from '#viewer/src/components/filters/filter-bar.tsx'
import { LiveDot } from '#viewer/src/components/status.tsx'
import {
  FAILED,
  isFiltering,
  isShown,
  type LogFilter,
  logKinds,
  NO_FILTER,
  SUBAGENTS,
  TEXT,
} from '#viewer/src/run/log-filter.ts'
import { AttemptLog } from './log.tsx'

const KIND_LABELS = {
  [TEXT]: 'attempt.log.kinds.text',
  [FAILED]: 'attempt.log.kinds.failed',
  [SUBAGENTS]: 'attempt.log.kinds.subagents',
} as const

const kindLabel = (kind: string, t: TFunction) => {
  const key = Object.entries(KIND_LABELS).find(([id]) => id === kind)?.[1]
  return key === undefined ? kind : t(key)
}

function countOf({ shown, total }: { shown: number; total: number }, t: TFunction) {
  if (shown === 0) {
    return t('attempt.log.noMatch')
  }
  return t('attempt.log.shown', { count: shown, total })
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
  const { t } = useTranslation()
  const paired = useMemo(() => pairResults(items.map(parseLogLine)), [items])
  const lines = useMemo(() => paired.filter((line) => line !== null), [paired])
  const filtering = isFiltering(filter)
  const shown = filtering ? lines.filter((line) => isShown(line, filter)).length : lines.length
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-separator bg-surface-secondary p-4 font-mono text-xs leading-relaxed">
        <p className="flex items-center gap-2 text-muted">
          {running && <LiveDot />}
          {running ? t('attempt.log.waiting') : t('attempt.log.empty')}
        </p>
      </div>
    )
  }
  return (
    <div className="rounded-xl border border-separator bg-surface-secondary font-mono text-xs leading-relaxed">
      <div className="sticky -top-1 z-10 flex flex-col gap-2 rounded-t-xl border-separator border-b bg-surface-secondary p-3">
        <FilterBar
          filter={filter}
          kinds={logKinds(lines).map((one) => ({ ...one, label: kindLabel(one.kind, t) }))}
          label={t('attempt.log.search')}
          legend={t('attempt.log.kindsLegend')}
          onClear={filtering ? () => onFilter(NO_FILTER) : undefined}
          onFilter={onFilter}
          summary={filtering ? countOf({ shown, total: lines.length }, t) : undefined}
        />
      </div>
      <div className="p-4">
        <AttemptLog filter={filter} lines={paired} />
      </div>
    </div>
  )
}
