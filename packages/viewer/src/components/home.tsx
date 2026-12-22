import type { FeatureSummary, TicketState } from '@bernard/telemetry/runs/features'
import type { ActorSummary, AttemptRef } from '@bernard/telemetry/runs/summary'
import { Card, Chip, Tooltip, tableVariants } from '@heroui/react'
import { Link, type ToOptions } from '@tanstack/react-router'
import type { SyntheticEvent } from 'react'
import { activeLaunch, type Launch } from '../../shared/actions.ts'
import { featureLabel } from '../../shared/labels.ts'
import { type FeatureFilter, startedByLabel } from '../feature-filter.ts'
import { activityLabel, day, duration, useNow } from '../format.ts'
import { attemptKey } from '../run/derive.ts'
import { runEnvironmentLine } from '../run/environment-line.ts'
import { Bernard } from './bernard.tsx'
import { LaunchCard } from './launch.tsx'
import { ProgressDots } from './progress-dots.tsx'
import { Picker } from './project/charts.tsx'
import { SlowBadge } from './slow-badge.tsx'
import { LiveDot, STATUS, StatusChip } from './status.tsx'
import { StepMark } from './step-mark.tsx'
import type { Tone } from './tone.ts'
import { TooltipLink } from './tooltip-link.tsx'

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

export function RunningSection({ features, launches }: { features: FeatureSummary[]; launches: Launch[] }) {
  const booting = launches.filter((launch) => launch.state !== 'started')
  const working = features.length > 0 || booting.some(activeLaunch)
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-lg tracking-tight">En cours</h2>
        <Bernard className="-my-3 mx-2 size-14" mood={working ? 'fired-up' : 'asleep'} working={working} />
      </div>
      {features.length === 0 && booting.length === 0 && (
        <p className="text-muted text-sm">Rien ne tourne : Bernard attend le prochain run.</p>
      )}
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
  const environment = runEnvironmentLine(run)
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
        <span className="text-muted text-xs">démarré {day(run.startedAt)}</span>
        <span className="text-muted text-xs">par {startedByLabel(summary.startedBy)}</span>
        <StatusChip status={run.status} />
        {resumed > 0 && (
          <Chip size="sm" variant="tertiary">
            repris ×{resumed}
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

// Warning: a plain table, not HeroUI's: React Aria's grid keeps Tab off the links inside its cells.
export function RecentFeatures({ features }: { features: FeatureSummary[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold text-lg tracking-tight">Features</h2>
      <div className={TABLE.base()}>
        <div className={TABLE.scrollContainer()}>
          <table aria-label="Features" className={TABLE.content({ className: 'min-w-[52rem]' })}>
            <thead className={TABLE.header()}>
              <tr>
                {['Feature', 'Lancé par', 'Amont', 'Tickets', 'Statut', 'Dernière activité'].map((column) => (
                  <th className={TABLE.column()} key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={TABLE.body()}>
              {features.length === 0 && (
                <tr>
                  <td className="p-4 text-center text-muted italic" colSpan={6}>
                    Aucune autre feature.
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
                      {startedByLabel(summary.startedBy)}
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
                      {summary.runs > 1 && ` · ${summary.runs} runs`}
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
  return (
    <ProgressDots
      of="steps"
      steps={steps.map(({ step, status, current }) => ({
        name: step,
        tone: status && STATUS[status].tone,
        current: current || status === 'running',
      }))}
    >
      {steps.map(({ step, status, lastAttempt }) => (
        <Tooltip delay={150} key={step}>
          <TooltipLink
            aria-label={`${step} : ${status ? STATUS[status].label : 'pas commencé'}`}
            className={`grid size-6 place-items-center ${OPENS_SESSION}`}
            onClick={stop}
            onPointerDown={stop}
            to={attemptLink(feature, lastAttempt)}
          >
            <StepMark tone={status && STATUS[status].tone} />
          </TooltipLink>
          <Tooltip.Content>
            {step} : {status ? STATUS[status].label : 'pas commencé'}
          </Tooltip.Content>
        </Tooltip>
      ))}
    </ProgressDots>
  )
}

const TICKET: Record<TicketState, { tone: Tone; label: string }> = {
  done: { tone: 'success', label: 'livré' },
  running: { tone: 'accent', label: 'en cours' },
  left: { tone: 'default', label: 'laissé par le run arrêté' },
  failed: { tone: 'danger', label: 'en échec' },
  blocked: { tone: 'warning', label: 'bloqué' },
  waiting: { tone: 'warning', label: 'question ouverte' },
  idle: { tone: 'default', label: 'en attente' },
}

function TicketsProgress({ feature, tickets }: { feature: string; tickets: FeatureSummary['tickets'] }) {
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
        const { tone, label } = TICKET[ticket.state]
        const where = ticket.state === 'done' || !ticket.step ? label : `${ticket.step} : ${label}`
        return (
          <Tooltip delay={150} key={ticket.id}>
            <TooltipLink
              aria-label={`${ticket.id} : ${where}`}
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
