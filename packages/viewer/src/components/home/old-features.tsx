import { Chip, tableVariants } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import type { FeatureRow } from '#viewer/shared/project.ts'
import { oldFeatureLabel } from '#viewer/src/feature-label.ts'
import { useFormat } from '#viewer/src/format.ts'

const TABLE = tableVariants({ variant: 'secondary' })

const DONE = { labelKey: 'home.old.done', color: 'success' } as const
const UNFINISHED = { labelKey: 'home.old.unfinished', color: 'default' } as const

const COLUMNS = [
  'home.old.columns.feature',
  'home.old.columns.upstream',
  'home.old.columns.ticketsDone',
  'home.old.columns.status',
  'home.old.columns.lastActivity',
] as const

export type OldFeature = FeatureRow & { past: NonNullable<FeatureRow['past']> }

/** The features started on a pipeline today's Bernard cannot run: a row each, that opens nothing. */
export function OldFeatures({ features }: { features: OldFeature[] }) {
  const { t } = useTranslation()
  const { day } = useFormat()
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-lg tracking-tight">{t('home.old.title')}</h2>
      <p className="text-muted text-sm">{t('home.old.intro')}</p>
      <div className={TABLE.base()}>
        <div className={TABLE.scrollContainer()}>
          <table aria-label={t('home.old.title')} className={TABLE.content({ className: 'min-w-[44rem]' })}>
            <thead className={TABLE.header()}>
              <tr>
                {COLUMNS.map((column) => (
                  <th className={TABLE.column()} key={column} scope="col">
                    {t(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={TABLE.body()}>
              {features.map((row) => {
                const { name, id } = oldFeatureLabel(row)
                const { labelKey, color } = row.state === 'done' ? DONE : UNFINISHED
                return (
                  <tr className={TABLE.row()} key={row.feature}>
                    <th className={TABLE.cell({ className: 'whitespace-nowrap text-start font-normal' })} scope="row">
                      <button
                        className="cursor-not-allowed font-medium text-muted"
                        disabled
                        title={t('home.old.noRun')}
                        type="button"
                      >
                        {name}
                      </button>
                      {id && <span className="ms-2 font-mono text-muted text-xs">{id}</span>}
                    </th>
                    <td className={TABLE.cell({ className: 'tabular-nums' })}>{row.past.upstreamSteps}</td>
                    <td className={TABLE.cell({ className: 'tabular-nums' })}>
                      {row.ticketsDone} / {row.ticketsTotal}
                    </td>
                    <td className={TABLE.cell()}>
                      <Chip color={color} size="sm" variant="soft">
                        {t(labelKey)}
                      </Chip>
                    </td>
                    <td className={TABLE.cell({ className: 'whitespace-nowrap text-muted text-xs tabular-nums' })}>
                      {day(row.lastActivity)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
