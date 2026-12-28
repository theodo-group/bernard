import { Picker } from '#viewer/src/components/project/charts.tsx'
import type { FeatureFilter } from '#viewer/src/feature-filter.ts'

type Whose = 'all' | 'mine'

const WHOSE: { id: Whose; label: string }[] = [
  { id: 'all', label: 'Tous' },
  { id: 'mine', label: 'Mes runs' },
]

export function HomeFilter({
  mine,
  by,
  user,
  starters,
  onChange,
}: Omit<FeatureFilter, 'user'> & {
  user: string | undefined
  starters: string[]
  onChange: (next: Omit<FeatureFilter, 'user'>) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {user !== undefined && (
        <Picker<Whose>
          label="Runs"
          onSelect={(whose) => onChange({ mine: whose === 'mine' ? true : undefined, by })}
          options={WHOSE}
          selected={mine ? 'mine' : 'all'}
        />
      )}
      <label className="flex items-center gap-2 text-muted text-xs">
        Lancé par
        <select
          aria-label="Lancé par"
          className="h-8 rounded-lg border border-separator bg-surface px-2 text-foreground text-sm"
          onChange={(event) => onChange({ mine, by: event.target.value === '' ? undefined : event.target.value })}
          value={by ?? ''}
        >
          <option value="">Tout le monde</option>
          {[...new Set([...starters, ...(by ? [by] : [])])].map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function NoMatch() {
  return <p className="text-muted text-sm">Aucun run pour ce filtre.</p>
}
