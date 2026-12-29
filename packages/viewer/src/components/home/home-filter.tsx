import { useTranslation } from 'react-i18next'
import { Picker } from '#viewer/src/components/project/charts.tsx'
import type { FeatureFilter } from '#viewer/src/feature-filter.ts'

type Whose = 'all' | 'mine'

const WHOSE = [
  { id: 'all', labelKey: 'home.filter.all' },
  { id: 'mine', labelKey: 'home.filter.mine' },
] as const satisfies { id: Whose; labelKey: string }[]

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
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-4">
      {user !== undefined && (
        <Picker<Whose>
          label={t('home.filter.runs')}
          onSelect={(whose) => onChange({ mine: whose === 'mine' ? true : undefined, by })}
          options={WHOSE.map(({ id, labelKey }) => ({ id, label: t(labelKey) }))}
          selected={mine ? 'mine' : 'all'}
        />
      )}
      <label className="flex items-center gap-2 text-muted text-xs">
        {t('home.filter.startedBy')}
        <select
          aria-label={t('home.filter.startedBy')}
          className="h-8 rounded-lg border border-separator bg-surface px-2 text-foreground text-sm"
          onChange={(event) => onChange({ mine, by: event.target.value === '' ? undefined : event.target.value })}
          value={by ?? ''}
        >
          <option value="">{t('home.filter.everyone')}</option>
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
  const { t } = useTranslation()
  return <p className="text-muted text-sm">{t('home.filter.noMatch')}</p>
}
