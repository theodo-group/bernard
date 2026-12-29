import { CircleCheck, CircleDollar, Clock, HandStop, Ticket } from '@gravity-ui/icons'
import { Table } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { FactoryFigures } from '#viewer/shared/project.ts'
import { BarList, ChartCard, KpiCard, Meter, Picker } from '#viewer/src/components/project/charts.tsx'
import { useProject } from '#viewer/src/components/project/context.tsx'
import { FeaturesTable } from '#viewer/src/components/project/features-table.tsx'
import { InterventionsTable } from '#viewer/src/components/project/interventions-table.tsx'
import { InterventionsTrend } from '#viewer/src/components/project/interventions-trend.tsx'
import { NONE, orNone, useFormat, utcDayOf } from '#viewer/src/format.ts'
import type { Format } from '#viewer/src/format-for.ts'
import { comparisonOf, firstPassOf } from '#viewer/src/interventions.ts'

export const Route = createFileRoute('/project/')({
  component: Overview,
})

function Overview() {
  const format = useFormat()
  const { aiCredits, durationOfMs, money, percent, tokens } = format
  const project = useProject()
  const { totals, features } = project
  const delivered = totals.ticketsTotal === 0 ? 0 : totals.ticketsDone / totals.ticketsTotal
  const helped = features.filter((row) => row.interventions.length > 0).length
  const helpedRate = features.length === 0 ? 0 : helped / features.length
  const interventions = features.reduce((count, row) => count + row.interventions.length, 0)
  const firstPass = firstPassOf(project.interventions.firstPass, format)
  return (
    <>
      <dl aria-label="Totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          detail={`${percent(delivered)} of the tickets delivered`}
          icon={Ticket}
          label="Tickets"
          tone="text-success"
          value={`${totals.ticketsDone} / ${totals.ticketsTotal}`}
        >
          <Meter bar="bg-success" className="h-2 w-full" rate={delivered} />
        </KpiCard>
        <KpiCard
          detail={`${percent(helpedRate)} of the features needed a human, ${interventions} interventions`}
          icon={HandStop}
          label="Human interventions"
          value={`${helped} / ${features.length}`}
        >
          <Meter bar="bg-foreground" className="h-2 w-full" rate={helpedRate} />
        </KpiCard>
        <KpiCard
          detail={firstPass.detail}
          icon={CircleCheck}
          label="First-pass rate"
          tone="text-success"
          value={firstPass.value}
        >
          <Meter bar="bg-success" className="h-2 w-full" rate={project.interventions.firstPass.rate ?? 0} />
        </KpiCard>
        <KpiCard
          detail={`${orNone(aiCredits(totals.aiCredits))} · ${orNone(tokens(totals.inputTokens))} in, ${orNone(tokens(totals.outputTokens))} out${totals.timedAttempts === totals.attempts ? '' : ` · ${totals.attempts - totals.timedAttempts} runs recorded no usage`}`}
          icon={CircleDollar}
          label="Cost (USD)"
          tone="text-accent-soft-foreground"
          value={orNone(money(totals.costUsd))}
        />
        <KpiCard
          detail={`Over ${totals.timedAttempts === totals.attempts ? '' : `the ${totals.timedAttempts} timed of `}${totals.attempts} runs, ${durationOfMs(totals.durationMs)} in total`}
          icon={Clock}
          label="Mean time a run"
          value={totals.timedAttempts === 0 ? NONE : durationOfMs(totals.durationMs / totals.timedAttempts)}
        />
      </dl>
      <FeaturesTable />
      <section aria-label="Human interventions" className="flex flex-col gap-4">
        <p className="text-muted text-sm">
          These figures count only the human interventions the records hold: a retry, an allowance, a block, answers and
          changes requested. A gate's approval and a merge are planned checkpoints and do not count; an intervention
          recorded before its step was written shows an unknown step.
        </p>
        <InterventionsTable />
        <div className="grid gap-4 xl:grid-cols-2">
          <InterventionsTrend />
          <VersionComparison />
        </div>
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        <CostByStep />
        <ChartCard subtitle="Time spent in each step, every attempt summed" title="Time by step">
          <BarList
            bar="bg-warning"
            empty="No step has run."
            rows={project.steps.map((profile) => ({
              label: profile.step,
              value: profile.totalMs,
              display: durationOfMs(profile.totalMs),
            }))}
          />
        </ChartCard>
      </div>
    </>
  )
}

const UNITS = [
  { id: 'usd', label: 'USD' },
  { id: 'aic', label: 'AI credits' },
] as const

/** USD and AI credits are never converted: the chart shows one unit at a time. */
function CostByStep() {
  const { aiCredits, money } = useFormat()
  const { steps } = useProject()
  const [unit, setUnit] = useState<(typeof UNITS)[number]['id']>('usd')
  return (
    <ChartCard
      action={<Picker label="Unit" onSelect={setUnit} options={[...UNITS]} selected={unit} />}
      subtitle="Where the spend goes, for the steps whose harness reports it"
      title="Cost by step"
    >
      <BarList
        empty={`No step reports a cost in ${unit === 'usd' ? 'USD' : 'AI credits'}.`}
        rows={steps.map((profile) => {
          const value = unit === 'usd' ? profile.costUsd : profile.aiCredits
          return {
            label: profile.step,
            value: value ?? 0,
            display: (unit === 'usd' ? money(value) : aiCredits(value)) || NONE,
          }
        })}
      />
    </ChartCard>
  )
}

const VERSION_ROWS = [
  { label: 'Interventions', of: (figures: FactoryFigures) => String(figures.interventions) },
  { label: 'Features', of: (figures: FactoryFigures) => String(figures.features) },
  { label: 'Tickets', of: (figures: FactoryFigures) => String(figures.tickets) },
  {
    label: 'First-pass rate',
    of: (figures: FactoryFigures, format: Format) => {
      const { value, detail } = firstPassOf(figures.firstPass, format)
      return `${value} · ${detail}`
    },
  },
  { label: 'First run', of: (figures: FactoryFigures) => utcDayOf(figures.firstRun) },
] as const

function VersionComparison() {
  const { byFactory } = useProject().interventions
  const format = useFormat()
  const [version, setVersion] = useState<string | undefined>(undefined)
  const picked = byFactory.some((figures) => figures.version === version) ? version : byFactory.at(-1)?.version
  const comparison = comparisonOf(byFactory, picked ?? '')
  return (
    <ChartCard
      action={
        <label className="flex items-center gap-2 text-muted text-xs">
          Version
          <select
            aria-label="Factory version"
            className="h-8 rounded-lg border border-separator bg-surface px-2 text-sm"
            onChange={(event) => setVersion(event.target.value)}
            value={comparison?.after.version ?? ''}
          >
            {byFactory.map((figures) => (
              <option key={figures.version} value={figures.version}>
                {figures.version}
              </option>
            ))}
          </select>
        </label>
      }
      subtitle="The figures of a factory version beside the version before it"
      title="Factory versions"
    >
      {comparison === undefined ? (
        <p className="text-muted text-sm">No run for these filters.</p>
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label="Before and after the version">
              <Table.Header>
                <Table.Column isRowHeader>Figure</Table.Column>
                <Table.Column>Before · {comparison.before?.version ?? NONE}</Table.Column>
                <Table.Column>After · {comparison.after.version}</Table.Column>
              </Table.Header>
              <Table.Body>
                {VERSION_ROWS.map(({ label, of }) => (
                  <Table.Row id={label} key={label}>
                    <Table.Cell>{label}</Table.Cell>
                    <Table.Cell>{comparison.before === undefined ? NONE : of(comparison.before, format)}</Table.Cell>
                    <Table.Cell>{of(comparison.after, format)}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </ChartCard>
  )
}
