import { type ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'

export interface TextAndKinds {
  query: string
  kinds: string[]
}

export function FilterBar({
  label,
  legend,
  kinds,
  filter,
  onFilter,
  summary,
  onClear,
  wrap = false,
  children,
}: {
  label: string
  legend: string
  kinds: { kind: string; label: string; count: number }[]
  filter: TextAndKinds
  onFilter: (filter: TextAndKinds) => void
  summary: string | undefined
  onClear: (() => void) | undefined
  wrap?: boolean
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const search = useRef<HTMLInputElement>(null)
  const { query, kinds: picked } = filter
  const toggle = (kind: string) =>
    onFilter({ query, kinds: picked.includes(kind) ? picked.filter((one) => one !== kind) : [...picked, kind] })
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {children}
        <input
          aria-label={label}
          className="h-8 min-w-40 flex-1 rounded-lg border border-[var(--field-border)] bg-field px-2.5 font-sans text-sm placeholder:text-muted focus-visible:outline-2 focus-visible:outline-foreground"
          onChange={({ currentTarget }) => onFilter({ query: currentTarget.value, kinds: picked })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query !== '') {
              event.stopPropagation()
              onFilter({ query: '', kinds: picked })
            }
          }}
          placeholder={label}
          ref={search}
          type="search"
          value={query}
        />
        <fieldset
          className={`-m-1 flex gap-1.5 p-1 ${wrap ? 'flex-wrap' : 'max-sm:w-full max-sm:overflow-x-auto sm:flex-wrap'}`}
        >
          <legend className="sr-only">{legend}</legend>
          {kinds.map(({ kind, label: text, count }) => (
            <button
              aria-pressed={picked.includes(kind)}
              className="h-7 shrink-0 cursor-pointer rounded-full bg-default px-2.5 font-sans text-xs hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-offset-1 aria-pressed:bg-foreground aria-pressed:text-background"
              key={kind}
              onClick={() => toggle(kind)}
              type="button"
            >
              {text} <span className="tabular-nums opacity-80">{count}</span>
            </button>
          ))}
        </fieldset>
      </div>
      <div
        className={summary === undefined ? 'sr-only' : 'flex min-h-6 items-center gap-3 font-sans text-muted text-xs'}
      >
        <span role="status">{summary}</span>
        {onClear && (
          <button
            className="min-h-6 cursor-pointer text-accent-soft-foreground hover:underline focus-visible:outline-2 focus-visible:outline-foreground"
            onClick={() => {
              onClear()
              search.current?.focus()
            }}
            type="button"
          >
            {t('filters.clear')}
          </button>
        )}
      </div>
    </>
  )
}
