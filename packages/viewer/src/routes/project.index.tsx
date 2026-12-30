import { CircleCheck, CircleDollar, Clock, HandStop, Ticket } from '@gravity-ui/icons'
import { Table } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FactoryFigures } from '#viewer/shared/project.ts'
import { BarList, ChartCard, KpiCard, Meter, Picker } from '#viewer/src/components/project/charts.tsx'
import { useProject } from '#viewer/src/components/project/context.tsx'
import { FeaturesTable } from '#viewer/src/components/project/features-table.tsx'
import { InterventionsTable } from '#viewer/src/components/project/interventions-table.tsx'
import { InterventionsTrend } from '#viewer/src/components/project/interventions-trend.tsx'
import { NONE, orNone, useFormat, utcDayOf } from '#viewer/src/format.ts'
import { useCurrentLanguage } from '#viewer/src/i18n/current-language.ts'
import type { Language } from '#viewer/src/i18n/languages.ts'
import { comparisonOf, firstPassOf } from '#viewer/src/interventions.ts'

export const Route = createFileRoute('/project/')({
  component: Overview,
})

function Overview() {
  const { t } = useTranslation()
  const language = useCurrentLanguage()
  const { aiCredits, durationOfMs, money, percent, tokens } = useFormat()
  const project = useProject()
  const { totals, features } = project
  const delivered = totals.ticketsTotal === 0 ? 0 : totals.ticketsDone / totals.ticketsTotal
  const helped = features.filter((row) => row.interventions.length > 0).length
  const helpedRate = features.length === 0 ? 0 : helped / features.length
  const interventions = features.reduce((count, row) => count + row.interventions.length, 0)
  const usage = {
    aiCredits: orNone(aiCredits(totals.aiCredits)),
    input: orNone(tokens(totals.inputTokens)),
    output: orNone(tokens(totals.outputTokens)),
  }
  const total = durationOfMs(totals.durationMs)
  const firstPass = firstPassOf(project.interventions.firstPass, language)
  return (
    <>
      <dl aria-label={t('project.totals.label')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          detail={t('project.totals.tickets.detail', { percent: percent(delivered) })}
          icon={Ticket}
          label={t('project.totals.tickets.label')}
          tone="text-success"
          value={`${totals.ticketsDone} / ${totals.ticketsTotal}`}
        >
          <Meter bar="bg-success" className="h-2 w-full" rate={delivered} />
        </KpiCard>
        <KpiCard
          detail={t('project.totals.interventions.detail', { percent: percent(helpedRate), count: interventions })}
          icon={HandStop}
          label={t('project.totals.interventions.label')}
          value={`${helped} / ${features.length}`}
        >
          <Meter bar="bg-foreground" className="h-2 w-full" rate={helpedRate} />
        </KpiCard>
        <KpiCard
          detail={firstPass.detail}
          icon={CircleCheck}
          label={t('project.totals.firstPass.label')}
          tone="text-success"
          value={firstPass.value}
        >
          <Meter bar="bg-success" className="h-2 w-full" rate={project.interventions.firstPass.rate ?? 0} />
        </KpiCard>
        <KpiCard
          detail={
            totals.timedAttempts === totals.attempts
              ? t('project.totals.cost.detail', usage)
              : t('project.totals.cost.detailUnrecorded', { ...usage, count: totals.attempts - totals.timedAttempts })
          }
          icon={CircleDollar}
          label={t('project.totals.cost.label')}
          tone="text-accent-soft-foreground"
          value={orNone(money(totals.costUsd))}
        />
        <KpiCard
          detail={
            totals.timedAttempts === totals.attempts
              ? t('project.totals.meanTime.detail', { count: totals.attempts, total })
              : t('project.totals.meanTime.detailTimed', { timed: totals.timedAttempts, count: totals.attempts, total })
          }
          icon={Clock}
          label={t('project.totals.meanTime.label')}
          value={totals.timedAttempts === 0 ? NONE : durationOfMs(totals.durationMs / totals.timedAttempts)}
        />
      </dl>
      <FeaturesTable />
      <section aria-label={t('project.interventions.label')} className="flex flex-col gap-4">
        <p className="text-muted text-sm">{t('project.interventions.note')}</p>
        <InterventionsTable />
        <div className="grid gap-4 xl:grid-cols-2">
          <InterventionsTrend />
          <VersionComparison />
        </div>
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        <CostByStep />
        <ChartCard subtitle={t('project.timeByStep.subtitle')} title={t('project.timeByStep.title')}>
          <BarList
            bar="bg-warning"
            empty={t('project.timeByStep.empty')}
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
  { id: 'usd', label: 'project.costByStep.usd' },
  { id: 'aic', label: 'project.costByStep.aiCredits' },
] as const

/** USD and AI credits are never converted: the chart shows one unit at a time. */
function CostByStep() {
  const { t } = useTranslation()
  const { aiCredits, money } = useFormat()
  const { steps } = useProject()
  const [unit, setUnit] = useState<(typeof UNITS)[number]['id']>('usd')
  return (
    <ChartCard
      action={
        <Picker
          label={t('project.costByStep.unit')}
          onSelect={setUnit}
          options={UNITS.map(({ id, label }) => ({ id, label: t(label) }))}
          selected={unit}
        />
      }
      subtitle={t('project.costByStep.subtitle')}
      title={t('project.costByStep.title')}
    >
      <BarList
        empty={unit === 'usd' ? t('project.costByStep.emptyUsd') : t('project.costByStep.emptyAiCredits')}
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
  { label: 'project.versions.rows.interventions', of: (figures: FactoryFigures) => String(figures.interventions) },
  { label: 'project.versions.rows.features', of: (figures: FactoryFigures) => String(figures.features) },
  { label: 'project.versions.rows.tickets', of: (figures: FactoryFigures) => String(figures.tickets) },
  {
    label: 'project.versions.rows.firstPass',
    of: (figures: FactoryFigures, language: Language) => {
      const { value, detail } = firstPassOf(figures.firstPass, language)
      return `${value} · ${detail}`
    },
  },
  { label: 'project.versions.rows.firstRun', of: (figures: FactoryFigures) => utcDayOf(figures.firstRun) },
] as const

function VersionComparison() {
  const { t } = useTranslation()
  const { byFactory } = useProject().interventions
  const language = useCurrentLanguage()
  const [version, setVersion] = useState<string | undefined>(undefined)
  const picked = byFactory.some((figures) => figures.version === version) ? version : byFactory.at(-1)?.version
  const comparison = comparisonOf(byFactory, picked ?? '')
  return (
    <ChartCard
      action={
        <label className="flex items-center gap-2 text-muted text-xs">
          {t('project.versions.version')}
          <select
            aria-label={t('project.versions.picker')}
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
      subtitle={t('project.versions.subtitle')}
      title={t('project.versions.title')}
    >
      {comparison === undefined ? (
        <p className="text-muted text-sm">{t('project.versions.empty')}</p>
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label={t('project.versions.table')}>
              <Table.Header>
                <Table.Column isRowHeader>{t('project.versions.figure')}</Table.Column>
                <Table.Column>
                  {t('project.versions.before', { version: comparison.before?.version ?? NONE })}
                </Table.Column>
                <Table.Column>{t('project.versions.after', { version: comparison.after.version })}</Table.Column>
              </Table.Header>
              <Table.Body>
                {VERSION_ROWS.map(({ label, of }) => (
                  <Table.Row id={label} key={label}>
                    <Table.Cell>{t(label)}</Table.Cell>
                    <Table.Cell>{comparison.before === undefined ? NONE : of(comparison.before, language)}</Table.Cell>
                    <Table.Cell>{of(comparison.after, language)}</Table.Cell>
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
