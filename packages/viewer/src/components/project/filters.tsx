import { ToggleButton, ToggleButtonGroup } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import { utcDay } from '#viewer/shared/day.ts'
import { FEATURE_STATES, type FeatureState, type ProjectFilters } from '#viewer/shared/project.ts'
import { FEATURE_STATE_LABEL } from './features-table.tsx'

const ALL = 'all'

const DAY_MS = 24 * 60 * 60 * 1000

const PRESETS = [
  { id: '7d', days: 7 },
  { id: '30d', days: 30 },
  { id: '90d', days: 90 },
  { id: ALL, days: undefined },
] as const

const FIELD_CLASS = 'h-8 rounded-lg border border-separator bg-surface px-2 text-sm'

const lastDays = (days: number) => utcDay(new Date(Date.now() - days * DAY_MS).toISOString())

const presetFrom = (days: number | undefined) => (days === undefined ? undefined : lastDays(days))

export const lastWeek = (): ProjectFilters => ({ from: lastDays(7) })

/** The preset the filters match, if any: a range that starts so many days ago and runs to today. */
const presetOf = ({ from, to }: ProjectFilters) =>
  to === undefined ? PRESETS.find(({ days }) => presetFrom(days) === from)?.id : undefined

export function Filters({
  filters,
  onFilters,
  steps,
  features,
}: {
  filters: ProjectFilters
  onFilters: (filters: ProjectFilters) => void
  steps: string[]
  features: { feature: string; label: string }[]
}) {
  const { t } = useTranslation()
  const set = (changed: Partial<ProjectFilters>) => onFilters({ ...filters, ...changed })
  const preset = presetOf(filters)
  return (
    <div className="flex flex-wrap items-end gap-3">
      <ToggleButtonGroup
        aria-label={t('project.filters.period')}
        onSelectionChange={(keys) => {
          const picked = PRESETS.find((p) => keys.has(p.id))
          if (picked) {
            set({ from: presetFrom(picked.days), to: undefined })
          }
        }}
        selectedKeys={preset === undefined ? [] : [preset]}
        selectionMode="single"
        size="sm"
      >
        {PRESETS.map(({ id, days }, index) => (
          <ToggleButton id={id} key={id}>
            {index > 0 && <ToggleButtonGroup.Separator />}
            {days === undefined ? t('project.filters.all') : t('project.filters.lastDays', { days })}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <label className="flex flex-col gap-1 text-muted text-xs">
        {t('project.filters.from')}
        <input
          className={FIELD_CLASS}
          onChange={(event) => set({ from: event.target.value || undefined })}
          type="date"
          value={filters.from ?? ''}
        />
      </label>
      <label className="flex flex-col gap-1 text-muted text-xs">
        {t('project.filters.to')}
        <input
          className={FIELD_CLASS}
          onChange={(event) => set({ to: event.target.value || undefined })}
          type="date"
          value={filters.to ?? ''}
        />
      </label>
      <label className="flex flex-col gap-1 text-muted text-xs">
        {t('project.filters.state')}
        <select
          aria-label={t('project.filters.state')}
          className={FIELD_CLASS}
          onChange={(event) => {
            const state = FEATURE_STATES.find((candidate) => candidate === event.target.value)
            set({ states: state === undefined ? undefined : [state] })
          }}
          value={filters.states?.[0] ?? ALL}
        >
          <option value={ALL}>{t('project.filters.any')}</option>
          {FEATURE_STATES.map((state: FeatureState) => (
            <option key={state} value={state}>
              {t(FEATURE_STATE_LABEL[state])}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-muted text-xs">
        {t('project.filters.step')}
        <select
          aria-label={t('project.filters.step')}
          className={FIELD_CLASS}
          onChange={(event) => set({ steps: event.target.value === ALL ? undefined : [event.target.value] })}
          value={filters.steps?.[0] ?? ALL}
        >
          <option value={ALL}>{t('project.filters.any')}</option>
          {steps.map((step) => (
            <option key={step} value={step}>
              {step}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-muted text-xs">
        {t('project.filters.useCase')}
        <select
          aria-label={t('project.filters.useCase')}
          className={FIELD_CLASS}
          onChange={(event) => set({ features: event.target.value === ALL ? undefined : [event.target.value] })}
          value={filters.features?.[0] ?? ALL}
        >
          <option value={ALL}>{t('project.filters.any')}</option>
          {features.map(({ feature, label }) => (
            <option key={feature} value={feature}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
