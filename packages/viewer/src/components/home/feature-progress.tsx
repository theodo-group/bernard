import type { FeatureSummary, TicketState } from '@bernard/telemetry/runs/features'
import type { AttemptRef } from '@bernard/telemetry/runs/summary'
import { Tooltip } from '@heroui/react'
import type { ToOptions } from '@tanstack/react-router'
import type { SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { StepMark } from '#viewer/src/components/graph/step-mark.tsx'
import { STATUS } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { TooltipLink } from '#viewer/src/components/tooltip-link.tsx'
import { attemptKey } from '#viewer/src/run/derive.ts'
import { ProgressDots } from './progress-dots.tsx'

const OPENS_SESSION =
  'relative z-10 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1'

const stop = (event: SyntheticEvent) => event.stopPropagation()

function attemptLink(feature: string, attempt: AttemptRef | undefined): ToOptions {
  return attempt
    ? {
        to: '/features/$feature',
        params: { feature },
        search: { attempt: attemptKey(attempt) },
      }
    : { to: '/features/$feature', params: { feature } }
}

export function StepsProgress({ feature, steps }: { feature: string; steps: FeatureSummary['steps'] }) {
  const { t } = useTranslation()
  if (steps.length === 0) {
    return <span className="text-muted text-xs">—</span>
  }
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
            <StepMark mark={status && marks[status].tone} />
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
  queued: { tone: 'default', labelKey: 'home.ticket.queued' },
  left: { tone: 'default', labelKey: 'home.ticket.left' },
  failed: { tone: 'danger', labelKey: 'home.ticket.failed' },
  blocked: { tone: 'warning', labelKey: 'home.ticket.blocked' },
  waiting: { tone: 'warning', labelKey: 'home.ticket.waiting' },
  idle: { tone: 'default', labelKey: 'home.ticket.idle' },
} as const satisfies Record<TicketState, { tone: Tone; labelKey: string }>

export function TicketsProgress({ feature, tickets }: { feature: string; tickets: FeatureSummary['tickets'] }) {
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
        const label = ticket.place === undefined ? t(labelKey) : t('home.ticket.queuedAt', { place: ticket.place })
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
              <StepMark mark={ticket.state === 'idle' ? undefined : ticket.state === 'queued' ? 'queued' : tone} />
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
