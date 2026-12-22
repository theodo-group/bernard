import { Alert, Card, Chip, Tooltip } from '@heroui/react'
import { createFileRoute } from '@tanstack/react-router'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { FeatureLane } from '#viewer/src/components/feature-lane.tsx'
import { TicketLane } from '#viewer/src/components/pipeline.tsx'
import { STATUS, StatusChip } from '#viewer/src/components/status.tsx'
import type { Tone } from '#viewer/src/components/tone.ts'
import { clock, day } from '#viewer/src/format.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import type { EnvironmentEvent } from '#viewer/src/run/trace.ts'

export const Route = createFileRoute('/features/$feature/')({
  component: PipelinePage,
})

function PipelinePage() {
  const { view, failure } = useRun()
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-4">
        {view.end?.status === 'stalled' && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Le run s’est arrêté sans livrer la feature</Alert.Title>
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
              <Alert.Title>Le run a échoué</Alert.Title>
              <Alert.Description>
                <p className="font-mono text-xs">{view.end.error}</p>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        <Card>
          <Card.Header>
            <Card.Title>Pipeline</Card.Title>
          </Card.Header>
          <Card.Content>
            {view.start ? (
              <>
                <FeatureLane />
                {view.tickets.map((ticket) => (
                  <TicketLane key={ticket.id} ticket={ticket} />
                ))}
                {view.tickets.length === 0 && (
                  <p className="rounded-xl border border-separator border-dashed p-4 text-center text-muted text-sm">
                    {view.end?.status === 'done'
                      ? 'L’étape tickets n’a trouvé aucun travail à faire.'
                      : 'Les tickets apparaissent une fois l’étape tickets passée.'}
                  </p>
                )}
              </>
            ) : failure ? (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>La trace du run est illisible</Alert.Title>
                  <Alert.Description>{failure}</Alert.Description>
                </Alert.Content>
              </Alert>
            ) : (
              <div className="flex flex-col items-center gap-3 py-10">
                <Bernard className="m-4 size-44" mood="happy" working />
                <p className="font-medium">En attente du démarrage du run…</p>
                <p className="text-muted text-sm">Bernard prépare ses outils : le pipeline s’affiche dès le départ.</p>
              </div>
            )}
          </Card.Content>
        </Card>
      </div>
      <div className="flex flex-col gap-4">
        <DecisionsCard />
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
  const { runs } = useRun().view
  return (
    <Card>
      <Card.Header>
        <Card.Title>Reprises</Card.Title>
        <Card.Description>Le run a repris là où les précédents s’étaient arrêtés.</Card.Description>
      </Card.Header>
      <Card.Content>
        <ol className="flex flex-col">
          {runs.map((segment, index) => {
            const isLast = index === runs.length - 1
            const status = segment.end?.status ?? (isLast ? 'running' : 'interrupted')
            const at = segment.end?.at ?? (isLast ? undefined : segment.lastAt)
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
                  <span className="text-muted text-xs tabular-nums">démarré {day(segment.start?.at)}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <StatusChip live={status === 'running'} status={status} />
                  <span className="text-muted text-xs tabular-nums">{clock(at)}</span>
                </div>
                {index > 0 &&
                  segment.human.map((human, humanIndex) => (
                    <div className="mt-1 font-mono text-xs" key={`${human.at}-${humanIndex}`}>
                      {human.event} · {human.ticket ?? 'feature'}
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
}

/** Each environment the runner worked in, such as a Coder workspace, and the last thing it did to it. */
function EnvironmentsCard() {
  const { environments } = useRun().view
  const last = [...new Map(environments.map((event) => [event.where, event])).values()]
  return (
    <Card>
      <Card.Header>
        <Card.Title>Environnements</Card.Title>
        <Card.Description>Ce que le runner en a fait en dernier dans ce run.</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col">
        {last.length === 0 && <p className="text-muted text-sm italic">Aucun environnement.</p>}
        {last.map((event) => (
          <div
            className="flex items-center justify-between gap-2 border-separator border-b py-2 font-mono text-xs last:border-b-0"
            key={event.where}
          >
            <span>{event.where}</span>
            <Tooltip delay={150}>
              <Tooltip.Trigger>
                <Chip color={event.error ? 'danger' : ACTION_TONE[event.action]} size="sm" variant="soft">
                  {event.error ? `${event.action} en échec` : event.action}
                </Chip>
              </Tooltip.Trigger>
              <Tooltip.Content>{`${event.action} à ${clock(event.at)}${event.error ? ` : ${event.error}` : ''}`}</Tooltip.Content>
            </Tooltip>
          </div>
        ))}
      </Card.Content>
    </Card>
  )
}

/** What the orchestrator decided instead of a human, under a `decide-and-log` policy. */
function DecisionsCard() {
  const { decisions } = useRun().view
  return (
    <Card>
      <Card.Header>
        <Card.Title>Décisions sans humain</Card.Title>
      </Card.Header>
      <Card.Content>
        {decisions.length === 0 && <p className="text-muted text-sm italic">Aucune.</p>}
        <ol className="flex flex-col">
          {decisions.map((d, index) => (
            <li
              className="relative border-separator border-l-2 pb-4 ps-4 text-sm wrap-anywhere last:border-l-transparent last:pb-0"
              key={`${d.at}-${d.actor}-${index}`}
            >
              <span
                aria-hidden
                className="absolute top-1 -left-[7px] size-3 rounded-full border-2 border-surface bg-success"
              />
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b className="font-mono">{d.actor}</b>
                <span>{d.decision.step}</span>
                <span className="ms-auto text-muted text-xs tabular-nums">{clock(d.at)}</span>
              </div>
              <div className="mt-0.5 text-muted text-xs leading-relaxed">
                {d.decision.kind} : {d.decision.detail}
              </div>
            </li>
          ))}
        </ol>
      </Card.Content>
    </Card>
  )
}
