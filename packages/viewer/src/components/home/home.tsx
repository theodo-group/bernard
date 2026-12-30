import type { FeatureSummary, TicketState } from '@bernard/telemetry/runs/features'
import type { ActorSummary, AttemptRef } from '@bernard/telemetry/runs/summary'
import { Card, Chip, Tooltip, tableVariants } from '@heroui/react'
import { Link, type ToOptions } from '@tanstack/react-router'
import type { SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { activeLaunch, type Launch } from '#viewer/shared/actions.ts'
import { featureLabel } from '#viewer/shared/labels.ts'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { StepMark } from '#viewer/src/components/graph/step-mark.tsx'
import { SlowBadge } from '#viewer/src/components/slow-badge.tsx'
import { LiveDot, STATUS, StatusChip } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import { startedByLabel } from '#viewer/src/feature-filter.ts'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { useCurrentLanguage } from '#viewer/src/i18n/current-language.ts'
import { attemptKey } from '#viewer/src/run/derive.ts'
import { runEnvironmentLine } from '#viewer/src/run/environment-line.ts'
import { LaunchCard } from './launch.tsx'
import { ProgressDots } from './progress-dots.tsx'

const featureHref = (feature: string): ToOptions => ({ to: '/features/$feature', params: { feature } })

const OPENS_SESSION =
  'relative z-10 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1'

const stop = (event: SyntheticEvent) => event.stopPropagation()

const attemptLink = (feature: string, attempt: AttemptRef | undefined): ToOptions =>
  attempt
    ? {
        to: '/features/$feature',
        params: { feature },
        search: { attempt: attemptKey(attempt) },
      }
    : featureHref(feature)

export function RunningSection({ features, launches }: { features: FeatureSummary[]; launches: Launch[] }) {
  const booting = launches.filter((launch) => launch.state !== 'started')
  const working = features.length > 0 || booting.some(activeLaunch)
  const { t } = useTranslation()
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-lg tracking-tight">{t('home.running.title')}</h2>
        <Bernard className="-my-3 mx-2 size-14" mood={working ? 'fired-up' : 'asleep'} working={working} />
      </div>
      {features.length === 0 && booting.length === 0 && <p className="text-muted text-sm">{t('home.running.idle')}</p>}
      {booting.map((launch) => (
        <LaunchCard key={launch.id} launch={launch} />
      ))}
      {features.map((summary) => (
        <RunCard key={summary.feature} summary={summary} />
      ))}
    </section>
  )
}

function RunCard({ summary }: { summary: FeatureSummary }) {
  const run = summary.latest
  const resumed = summary.runs - 1
  const feature = featureLabel(summary.feature, summary.slug)
  const { t } = useTranslation()
  const environment = runEnvironmentLine(run, useCurrentLanguage())
  const { day } = useFormat()
  return (
    <Card className="lift relative transition-shadow hover:shadow-md">
      <Card.Header className="flex-row flex-wrap items-baseline justify-start gap-x-3 gap-y-1 text-start">
        {/* The title's link covers the whole card; what opens a session sits above it. */}
        <Link
          className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent focus-visible:after:outline-offset-2"
          params={{ feature: run.feature }}
          to="/features/$feature"
        >
          <Card.Title>{feature.name}</Card.Title>
        </Link>
        {feature.id && <span className="font-mono text-muted text-xs">{feature.id}</span>}
        <span className="text-muted text-xs">{t('home.running.started', { day: day(run.startedAt) })}</span>
        <span className="text-muted text-xs">
          {t('home.running.by', { name: startedByLabel(summary.startedBy, t) })}
        </span>
        <StatusChip status={run.status} />
        {resumed > 0 && (
          <Chip size="sm" variant="tertiary">
            {t('home.running.resumed', { times: resumed })}
          </Chip>
        )}
      </Card.Header>
      <Card.Content className="flex flex-col gap-2.5">
        <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-6">
          <div className="sm:w-72">
            <UpstreamProgress feature={run.feature} steps={summary.steps} />
          </div>
          <TicketsProgress feature={run.feature} tickets={summary.tickets} />
        </div>
        {environment && <p className="font-mono text-muted text-xs">{environment}</p>}
        {run.actors.flatMap(({ actor, attempt }) =>
          attempt ? [<NowLine actor={actor} attempt={attempt} feature={run.feature} key={actor} run={run.id} />] : [],
        )}
      </Card.Content>
    </Card>
  )
}

function NowLine(props: {
  actor: string
  attempt: NonNullable<ActorSummary['attempt']>
  feature: string
  run: string
}) {
  const { actor, attempt, feature, run } = props
  const now = useNow(true)
  const { activityLabel, duration } = useFormat()
  const activity = activityLabel(attempt, now)
  return (
    <Link
      className="relative z-10 flex min-w-0 items-center gap-2 rounded-md font-mono text-xs hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
      params={{ feature }}
      search={{ attempt: attemptKey({ run, id: attempt.id }) }}
      to="/features/$feature"
    >
      <span className="flex text-accent">
        <LiveDot />
      </span>
      <span className="truncate">
        {`${actor.replace('ticket-', '')} · ${attempt.step} #${attempt.attempt} · ${duration({ from: attempt.startedAt, to: undefined }, now)}`}
        {activity && <span className="text-muted"> · {activity}</span>}
      </span>
      <SlowBadge attempt={attempt} now={now} />
    </Link>
  )
}

const TABLE = tableVariants({ variant: 'secondary' })

const COLUMNS = [
  'home.recent.columns.feature',
  'home.recent.columns.startedBy',
  'home.recent.columns.upstream',
  'home.recent.columns.tickets',
  'home.recent.columns.status',
  'home.recent.columns.lastActivity',
] as const

// Warning: a plain table, not HeroUI's: React Aria's grid keeps Tab off the links inside its cells.
export function RecentFeatures({ features }: { features: FeatureSummary[] }) {
  const { t } = useTranslation()
  const { day } = useFormat()
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-lg tracking-tight">{t('home.recent.title')}</h2>
      <div className={TABLE.base()}>
        <div className={TABLE.scrollContainer()}>
          <table aria-label={t('home.recent.title')} className={TABLE.content({ className: 'min-w-[52rem]' })}>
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
              {features.length === 0 && (
                <tr>
                  <td className="p-4 text-center text-muted italic" colSpan={6}>
                    {t('home.recent.none')}
                  </td>
                </tr>
              )}
              {features.map((summary) => {
                const feature = featureLabel(summary.feature, summary.slug)
                return (
                  <tr className={TABLE.row()} key={summary.feature}>
                    <th className={TABLE.cell({ className: 'whitespace-nowrap text-start font-normal' })} scope="row">
                      <Link
                        className="rounded font-medium hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                        {...featureHref(summary.feature)}
                      >
                        {feature.name}
                      </Link>
                      {feature.id && <span className="ms-2 font-mono text-muted text-xs">{feature.id}</span>}
                    </th>
                    <td className={TABLE.cell({ className: 'text-muted text-xs' })}>
                      {startedByLabel(summary.startedBy, t)}
                    </td>
                    <td className={TABLE.cell()}>
                      <UpstreamProgress feature={summary.feature} steps={summary.steps} />
                    </td>
                    <td className={TABLE.cell()}>
                      <TicketsProgress feature={summary.feature} tickets={summary.tickets} />
                    </td>
                    <td className={TABLE.cell()}>
                      <StatusChip status={summary.latest.status} />
                    </td>
                    <td className={TABLE.cell({ className: 'whitespace-nowrap text-muted text-xs tabular-nums' })}>
                      {day(summary.latest.updatedAt)}
                      {summary.runs > 1 && ` · ${t('home.recent.runs', { count: summary.runs })}`}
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

function UpstreamProgress({ feature, steps }: { feature: string; steps: FeatureSummary['steps'] }) {
  const { t } = useTranslation()
  const marks = { ...STATUS, waiting: { labelKey: 'home.step.waiting', tone: 'warning' } } as const
  const where = (name: string, status: keyof typeof marks | undefined) =>
    t('home.step.where', { step: name, label: t(status ? marks[status].labelKey : 'home.step.notStarted') })
  return (
    <ProgressDots
      of="steps"
      steps={steps.map(({ step, status, current }) => ({
        name: step,
        tone: status && marks[status].tone,
        current: current || status === 'running',
      }))}
    >
      {steps.map(({ step: name, status, lastAttempt }) => (
        <Tooltip delay={150} key={name}>
          <TooltipLink
            aria-label={where(name, status)}
            className={`grid size-6 place-items-center ${OPENS_SESSION}`}
            onClick={stop}
            onPointerDown={stop}
            to={attemptLink(feature, lastAttempt)}
          >
            <StepMark tone={status && marks[status].tone} />
          </TooltipLink>
          <Tooltip.Content>{where(name, status)}</Tooltip.Content>
        </Tooltip>
      ))}
    </ProgressDots>
  )
}

const TICKET = {
  done: { tone: 'success', labelKey: 'home.ticket.done' },
  running: { tone: 'accent', labelKey: 'home.ticket.running' },
  left: { tone: 'default', labelKey: 'home.ticket.left' },
  failed: { tone: 'danger', labelKey: 'home.ticket.failed' },
  blocked: { tone: 'warning', labelKey: 'home.ticket.blocked' },
  waiting: { tone: 'warning', labelKey: 'home.ticket.waiting' },
  idle: { tone: 'default', labelKey: 'home.ticket.idle' },
} as const satisfies Record<TicketState, { tone: Tone; labelKey: string }>

function TicketsProgress({ feature, tickets }: { feature: string; tickets: FeatureSummary['tickets'] }) {
  const { t } = useTranslation()
  if (tickets.length === 0) {
    return <span className="text-muted text-xs">—</span>
  }
  return (
    <ProgressDots
      of="tickets"
      steps={tickets.map(({ id, state }) => ({
        name: id,
        tone: state === 'idle' ? undefined : TICKET[state].tone,
        current: state === 'running',
      }))}
    >
      {tickets.map((ticket) => {
        const { tone, labelKey } = TICKET[ticket.state]
        const label = t(labelKey)
        const where =
          ticket.state === 'done' || !ticket.step ? label : t('home.step.where', { step: ticket.step, label })
        return (
          <Tooltip delay={150} key={ticket.id}>
            <TooltipLink
              aria-label={t('home.ticket.where', { ticket: ticket.id, label: where })}
              className={`grid size-6 place-items-center ${OPENS_SESSION}`}
              onClick={stop}
              onPointerDown={stop}
              to={attemptLink(feature, ticket.lastAttempt)}
            >
              <StepMark tone={ticket.state === 'idle' ? undefined : tone} />
            </TooltipLink>
            <Tooltip.Content className="max-w-sm">
              <p className="font-medium">
                <span className="font-mono">{ticket.id}</span>
                {ticket.title && ` · ${ticket.title}`}
              </p>
              <p className="text-xs">{where}</p>
            </Tooltip.Content>
          </Tooltip>
        )
      })}
    </ProgressDots>
  )
}
