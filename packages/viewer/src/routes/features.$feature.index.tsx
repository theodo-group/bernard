import { Alert, Card, Chip, Tooltip } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { Trans, useTranslation } from 'react-i18next'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { DecisionsCard } from '#viewer/src/components/decisions/card.tsx'
import { FeatureLane } from '#viewer/src/components/graph/feature-lane.tsx'
import { TicketLane } from '#viewer/src/components/graph/pipeline.tsx'
import { InlineCode } from '#viewer/src/components/inline-code.tsx'
import { STATUS, StatusChip } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { useFormat } from '#viewer/src/format.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import { runDecisions } from '#viewer/src/run/decisions/decisions.ts'
import type { EnvironmentEvent } from '#viewer/src/run/trace.ts'

export const Route = createFileRoute('/features/$feature/')({
  component: PipelinePage,
})

function PipelinePage() {
  const { view, failure } = useRun()
  const decisions = runDecisions(view)
  const { t } = useTranslation()
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-4">
        {view.end?.status === 'stalled' && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t('feature.pipeline.stalled')}</Alert.Title>
              <Alert.Description>
                <ul className="font-mono text-xs">
                  {view.end.waiting.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        {view.end?.status === 'failed' && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t('feature.pipeline.failed')}</Alert.Title>
              <Alert.Description>
                <p className="font-mono text-xs">{view.end.error}</p>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        <Card>
          <Card.Header>
            <Card.Title>{t('feature.pipeline.title')}</Card.Title>
          </Card.Header>
          <Card.Content>
            {view.start ? (
              <>
                <FeatureLane decisions={decisions} />
                {view.tickets.map((ticket) => (
                  <TicketLane decisions={decisions} key={ticket.id} ticket={ticket} />
                ))}
                {view.tickets.length === 0 && (
                  <p className="rounded-xl border border-separator border-dashed p-4 text-center text-muted text-sm">
                    {view.end?.status === 'done' ? t('feature.pipeline.noWork') : t('feature.pipeline.ticketsLater')}
                  </p>
                )}
              </>
            ) : failure ? (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>{t('feature.pipeline.unreadable')}</Alert.Title>
                  <Alert.Description>{failure}</Alert.Description>
                </Alert.Content>
              </Alert>
            ) : (
              <div className="flex flex-col items-center gap-3 py-10">
                <Bernard className="m-4 size-44" mood="happy" working />
                <p className="font-medium">{t('feature.pipeline.waiting')}</p>
                <p className="text-muted text-sm">{t('feature.pipeline.preparing')}</p>
              </div>
            )}
          </Card.Content>
        </Card>
      </div>
      <div className="flex flex-col gap-4">
        <DecisionsCard decisions={decisions} />
        {view.runs.length > 1 && <ResumesCard />}
        <EnvironmentsCard />
      </div>
    </div>
  )
}

const DOT: Record<Tone, string> = {
  default: 'bg-border',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
}

function ResumesCard() {
  const { clock, dateAndTime } = useFormat()
  const { runs, attempts } = useRun().view
  const { t } = useTranslation()
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('feature.resumes.title')}</Card.Title>
        <Card.Description>{t('feature.resumes.description')}</Card.Description>
      </Card.Header>
      <Card.Content>
        <ol className="flex flex-col">
          {runs.map((segment, index) => {
            const isLast = index === runs.length - 1
            const status = segment.end?.status ?? (isLast ? 'running' : 'interrupted')
            const at = segment.end?.at ?? (isLast ? undefined : segment.lastAt)
            const first = index > 0 ? attempts.find((attempt) => attempt.run === segment.run) : undefined
            return (
              <li
                className="relative border-separator border-l-2 pb-4 ps-4 text-sm wrap-anywhere last:border-l-transparent last:pb-0"
                key={segment.run}
              >
                <span
                  aria-hidden
                  className={`absolute top-1 -left-[7px] size-3 rounded-full border-2 border-surface ${DOT[STATUS[status].tone]}`}
                />
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <b className="font-mono">{segment.run}</b>
                  {segment.start && (
                    <span className="text-muted text-xs tabular-nums">
                      {t('feature.resumes.started', dateAndTime(segment.start.at))}
                    </span>
                  )}
                </div>
                {first && (
                  <p className="mt-1 font-medium">
                    <Trans
                      components={{ code: <InlineCode /> }}
                      i18nKey="feature.resumes.from"
                      values={{ place: [first.ticket, first.step].filter(Boolean).join(' · ') }}
                    />
                  </p>
                )}
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <StatusChip live={status === 'running'} status={status} />
                  <span className="text-muted text-xs tabular-nums">{clock(at)}</span>
                </div>
                {index > 0 &&
                  segment.human.map((human, humanIndex) => (
                    <div className="mt-1 font-mono text-xs" key={`${human.at}-${humanIndex}`}>
                      {human.event} · {human.ticket ?? t('common.lane.feature')}
                      {human.step && ` · ${human.step}`}
                    </div>
                  ))}
                {!isLast && segment.end?.status === 'stalled' && (
                  <ul className="mt-1 font-mono text-muted text-xs">
                    {segment.end.waiting.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ol>
      </Card.Content>
    </Card>
  )
}

const ACTION_TONE: Record<EnvironmentEvent['action'], Tone> = {
  create: 'warning',
  start: 'success',
  restart: 'warning',
  update: 'warning',
  stop: 'default',
  wait: 'warning',
  queue: 'warning',
  unqueue: 'success',
}

/** Each environment the runner worked in, such as a Coder workspace, and the last thing it did to it. */
const ACTION = {
  create: 'feature.environments.actions.create',
  start: 'feature.environments.actions.start',
  restart: 'feature.environments.actions.restart',
  update: 'feature.environments.actions.update',
  stop: 'feature.environments.actions.stop',
  wait: 'feature.environments.actions.wait',
  queue: 'feature.environments.actions.queue',
  unqueue: 'feature.environments.actions.unqueue',
} as const

const TAKEN = {
  create: 'feature.environments.taken.create',
  start: 'feature.environments.taken.start',
  restart: 'feature.environments.taken.restart',
  update: 'feature.environments.taken.update',
  stop: 'feature.environments.taken.stop',
  wait: 'feature.environments.taken.wait',
  queue: 'feature.environments.taken.queue',
  unqueue: 'feature.environments.taken.unqueue',
} as const

function EnvironmentsCard() {
  const { clock } = useFormat()
  const { environments } = useRun().view
  const last = [...new Map(environments.map((event) => [event.where, event])).values()]
  const { t } = useTranslation()
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('feature.environments.title')}</Card.Title>
        <Card.Description>{t('feature.environments.description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col">
        {last.length === 0 && <p className="text-muted text-sm italic">{t('feature.environments.none')}</p>}
        {last.map((event) => (
          <div
            className="flex items-center justify-between gap-2 border-separator border-b py-2 font-mono text-xs last:border-b-0"
            key={event.where}
          >
            <span>{event.where}</span>
            <Tooltip delay={150}>
              <Tooltip.Trigger>
                <Chip color={event.error ? 'danger' : ACTION_TONE[event.action]} size="sm" variant="soft">
                  {event.error
                    ? t('feature.environments.failed', { action: t(ACTION[event.action]) })
                    : t(TAKEN[event.action])}
                </Chip>
              </Tooltip.Trigger>
              <Tooltip.Content>
                {event.error
                  ? t('feature.environments.atWithError', {
                      action: t(ACTION[event.action]),
                      time: clock(event.at),
                      error: event.error,
                    })
                  : t('feature.environments.at', { action: t(TAKEN[event.action]), time: clock(event.at) })}
              </Tooltip.Content>
            </Tooltip>
          </div>
        ))}
      </Card.Content>
    </Card>
  )
}
