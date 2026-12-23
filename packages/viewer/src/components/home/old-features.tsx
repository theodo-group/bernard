import { Chip, tableVariants } from '@heroui/react'
import type { FeatureRow } from '#viewer/shared/project.ts'
import { oldFeatureLabel } from '#viewer/src/feature-label.ts'
import { day } from '#viewer/src/format.ts'

const TABLE = tableVariants({ variant: 'secondary' })

const DONE = { label: 'livré', color: 'success' } as const
const UNFINISHED = { label: 'inachevé', color: 'default' } as const

const COLUMNS = ['Feature', 'Étapes amont', 'Tickets livrés', 'Statut', 'Dernière activité']

export type OldFeature = FeatureRow & { past: NonNullable<FeatureRow['past']> }

/** The features started on a pipeline today's Bernard cannot run: a row each, that opens nothing. */
export function OldFeatures({ features }: { features: OldFeature[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-lg tracking-tight">Anciennes features</h2>
      <p className="text-muted text-sm">
        Cette version de Bernard ne sait plus reprendre leur pipeline. Leurs chiffres sont sur la page projet.
      </p>
      <div className={TABLE.base()}>
        <div className={TABLE.scrollContainer()}>
          <table aria-label="Anciennes features" className={TABLE.content({ className: 'min-w-[44rem]' })}>
            <thead className={TABLE.header()}>
              <tr>
                {COLUMNS.map((column) => (
                  <th className={TABLE.column()} key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={TABLE.body()}>
              {features.map((row) => {
                const { name, id } = oldFeatureLabel(row)
                const { label, color } = row.state === 'done' ? DONE : UNFINISHED
                return (
                  <tr className={TABLE.row()} key={row.feature}>
                    <th className={TABLE.cell({ className: 'whitespace-nowrap text-start font-normal' })} scope="row">
                      <button
                        className="cursor-not-allowed font-medium text-muted"
                        disabled
                        title="Pas de run à ouvrir : pipeline d’une autre version de Bernard"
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
                        {label}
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
