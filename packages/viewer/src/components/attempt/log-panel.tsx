import { type PairedLine, pairResults, parseLogLine } from '@bernard/telemetry/log-line'
import { type RefObject, useMemo, useRef } from 'react'
import { LiveDot } from '#viewer/src/components/status.tsx'
import { isFiltering, isShown, type LogFilter, logKinds, NO_FILTER } from '#viewer/src/run/log-filter.ts'
import { AttemptLog } from './log.tsx'

function Filters({
  lines,
  filter,
  onFilter,
  search,
}: {
  lines: PairedLine[]
  filter: LogFilter
  onFilter: (filter: LogFilter) => void
  search: RefObject<HTMLInputElement | null>
}) {
  const { query, kinds } = filter
  const toggle = (kind: string) =>
    onFilter({ query, kinds: kinds.includes(kind) ? kinds.filter((one) => one !== kind) : [...kinds, kind] })
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        aria-label="Chercher dans le log"
        className="h-8 min-w-40 flex-1 rounded-lg border border-[var(--field-border)] bg-field px-2.5 font-sans text-sm placeholder:text-muted focus-visible:outline-2 focus-visible:outline-foreground"
        onChange={({ currentTarget }) => onFilter({ query: currentTarget.value, kinds })}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query !== '') {
            event.stopPropagation()
            onFilter({ query: '', kinds })
          }
        }}
        placeholder="Chercher dans le log"
        ref={search}
        type="search"
        value={query}
      />
      <fieldset className="-m-1 flex gap-1.5 p-1 max-sm:w-full max-sm:overflow-x-auto sm:flex-wrap">
        <legend className="sr-only">Types de lignes</legend>
        {logKinds(lines).map(({ kind, count }) => (
          <button
            aria-pressed={kinds.includes(kind)}
            className="h-7 shrink-0 cursor-pointer rounded-full bg-default px-2.5 font-sans text-xs hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-offset-1 aria-pressed:bg-foreground aria-pressed:text-background"
            key={kind}
            onClick={() => toggle(kind)}
            type="button"
          >
            {kind} <span className="tabular-nums opacity-80">{count}</span>
          </button>
        ))}
      </fieldset>
    </div>
  )
}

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
  const search = useRef<HTMLInputElement>(null)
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
        <Filters filter={filter} lines={lines} onFilter={onFilter} search={search} />
        <div className={filtering ? 'flex items-center gap-3 font-sans text-muted text-xs' : 'sr-only'}>
          <span role="status">{filtering && countOf({ shown, total: lines.length })}</span>
          {filtering && (
            <button
              className="cursor-pointer text-accent-soft-foreground hover:underline focus-visible:outline-2 focus-visible:outline-foreground"
              onClick={() => {
                onFilter(NO_FILTER)
                search.current?.focus()
              }}
              type="button"
            >
              Effacer les filtres
            </button>
          )}
        </div>
      </div>
      <div className="p-4">
        <AttemptLog filter={filter} lines={paired} />
      </div>
    </div>
  )
}
