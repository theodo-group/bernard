import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { isParallel, stepKind } from '@bernard/contracts/step/step'
import { isIn, type TicketStanding, ticketLane } from '@bernard/telemetry/runs/lanes'
import { ArrowRight, Check } from '@gravity-ui/icons'
import { Chip, Tooltip } from '@heroui/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { WaitActions } from '#viewer/src/components/actions/wait-actions.tsx'
import { LiveDot, StatusChip } from '#viewer/src/components/status.tsx'
import { useFormat, useNow } from '#viewer/src/format.ts'
import { useRun } from '#viewer/src/run/current-run.ts'
import type { PlacedDecision } from '#viewer/src/run/decisions/decisions.ts'
import { inScope, scopeOf } from '#viewer/src/run/decisions/scope.ts'
import { type Attempt, graphLayout, graphOf } from '#viewer/src/run/derive.ts'
import { isInLane, laneChip, laneLabel } from '#viewer/src/run/lanes.ts'
import { ranKind, ranSteps } from '#viewer/src/run/ran-steps.ts'
import type { TicketRef } from '#viewer/src/run/trace.ts'
import { usageLabel, usageOf } from '#viewer/src/run/usage.ts'
import { inFlight, type Work, workLabel } from '#viewer/src/run/work.ts'
import { ParallelNode, StepNode } from './step-node.tsx'

const Arrow = () => <ArrowRight aria-hidden className="size-3.5 shrink-0 self-center text-border" />

export function Flow({ children }: { children: ReactNode[] }) {
  return (
    <div className="flex flex-wrap items-stretch gap-1.5">
      {children.flatMap((child, index) => (index === 0 ? [child] : [<Arrow key={`arrow-${index}`} />, child]))}
    </div>
  )
}

export function Lane({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <section className="lane rise flex flex-col gap-3 border-separator border-t py-5 first:border-t-0 first:pt-1 last:pb-1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{head}</header>
      {children}
    </section>
  )
}

export function DoneBox({ done }: { done: boolean }) {
  const { t } = useTranslation()
  return (
    <div
      className={`flex items-center gap-1.5 rounded-xl border px-3 font-semibold text-sm ${done ? 'border-success/40 bg-success/10 text-success' : 'border-separator border-dashed text-muted'}`}
    >
      {done && <Check aria-hidden className="size-3.5" />}
      {t('feature.graph.done')}
    </div>
  )
}

/** A lane's name: `feature`, or a ticket's id, in a badge. */
export const LaneBadge = ({ children }: { children: ReactNode }) => (
  <span className="rounded-lg bg-default px-2 py-0.5 font-bold font-mono text-sm">{children}</span>
)

/** A ticket's way through the ticket graph: the main path to DONE, then the detours. */
export function TicketLane({ ticket, decisions }: { ticket: TicketRef; decisions: PlacedDecision[] }) {
  const { t } = useTranslation()
  const { view, live } = useRun()
  const { start, attempts, actors, views, done } = view
  const pipeline = start?.pipeline
  const name = pipeline && graphOf(pipeline.delivery, ticket)
  const delivery = name === undefined ? undefined : pipeline && deliveryGraphs(pipeline.delivery)[name]
  if (!start || (pipeline && !delivery)) {
    return null
  }
  const own = attempts.filter((a) => a.ticket === ticket.id)
  const { path, detours, lanes } = delivery ? graphLayout(delivery) : { path: ranSteps(own), detours: [], lanes: {} }
  const actor = `ticket-${ticket.id}`
  const paths = actors[actor] ?? []
  const isDone = done.has(ticket.id) || paths.includes('DONE')
  const lane = ticketLane(views[actor], { driven: live })
  const work = live && !isDone ? inFlight(view, ticket.id) : []

  const current = (step: string) => !isDone && isIn(paths, step)
  const decided = (step: string) => inScope(decisions, scopeOf({ ticket: ticket.id, step }))
  const kindOf = (step: string) => {
    if (delivery === undefined) {
      return ranKind(own, step)
    }
    const declared = delivery.steps[step]
    if (declared === undefined || isParallel(declared)) {
      throw new Error(`"${step}" is not a plain step of the graph`)
    }
    return stepKind(declared)
  }
  const node = (step: string, { detour, parallelStep }: { detour?: boolean; parallelStep?: string } = {}) => (
    <StepNode
      attempts={own.filter((a) => a.step === step)}
      current={parallelStep === undefined ? current(step) : !isDone && isInLane(paths, { parallelStep, lane: step })}
      decisions={decided(step)}
      detour={detour}
      standing={lane?.tone === 'left' ? 'left' : 'live'}
      kind={kindOf(step)}
      work={step === lane?.step ? work : undefined}
      key={step}
      name={step}
    />
  )
  // Only the detours the ticket took: the others are the graph's, not this ticket's story.
  const stepNode = (step: string) => {
    const inside = lanes[step]
    return inside === undefined ? (
      node(step)
    ) : (
      <ParallelNode
        current={current(step)}
        key={step}
        name={step}
        standing={lane?.tone === 'left' ? 'left' : 'live'}
        work={step === lane?.step ? work : undefined}
      >
        {inside.map((lane) => node(lane, { parallelStep: step }))}
      </ParallelNode>
    )
  }
  const taken = detours.filter((step) => current(step) || own.some((a) => a.step === step) || decided(step).length > 0)
  const untaken = detours.filter((step) => !taken.includes(step))

  return (
    <Lane
      head={
        <>
          <LaneBadge>{ticket.id}</LaneBadge>
          <span className="font-medium">{ticket.title ?? t('common.lane.ticket')}</span>
          <TicketStatus
            work={work}
            isDone={isDone}
            live={live}
            lane={lane}
            started={paths.length > 0 || own.length > 0}
            ticket={ticket}
          />
          <TicketFacts own={own} ticket={ticket} />
        </>
      }
    >
      <Flow>{[...path.map(stepNode), <DoneBox done={isDone} key="DONE" />]}</Flow>
      <Detours
        node={(step, options) => (lanes[step] === undefined ? node(step, options) : stepNode(step))}
        taken={taken}
        untaken={untaken}
      />
      {!isDone && <WaitActions ticket={ticket.id} />}
    </Lane>
  )
}

function TicketFacts({ ticket, own }: { ticket: TicketRef; own: Attempt[] }) {
  const format = useFormat()
  const { t } = useTranslation()
  return (
    <>
      {ticket.dependsOn.length > 0 && (
        <span className="text-muted text-xs">
          {t('feature.graph.dependsOn', { tickets: ticket.dependsOn.join(', ') })}
        </span>
      )}
      {own.length > 0 && (
        <span className="text-muted text-xs">
          {[t('feature.graph.sessions', { count: own.length }), usageLabel(usageOf(own), format)]
            .filter(Boolean)
            .join(', ')}
        </span>
      )}
    </>
  )
}

export function Detours(props: {
  taken: string[]
  untaken: string[]
  node: (step: string, options?: { detour?: boolean }) => ReactNode
}) {
  const { taken, untaken, node } = props
  const { t } = useTranslation()
  if (taken.length === 0) {
    return null
  }
  return (
    <div className="flex flex-wrap items-stretch gap-1.5 border-separator border-l-2 border-dashed pl-3">
      <span className="self-center text-muted text-xs">{t('feature.graph.detours')}</span>
      {taken.map((step) => node(step, { detour: true }))}
      {untaken.length > 0 && (
        <Tooltip delay={150}>
          <Tooltip.Trigger className="self-center">
            <span className="text-muted text-xs">{t('feature.graph.untaken', { count: untaken.length })}</span>
          </Tooltip.Trigger>
          <Tooltip.Content>{untaken.join(', ')}</Tooltip.Content>
        </Tooltip>
      )}
    </div>
  )
}

function TicketStatus(props: {
  ticket: TicketRef
  lane: TicketStanding | undefined
  isDone: boolean
  started: boolean
  live: boolean
  work: Work[]
}) {
  const { done } = useRun().view
  const now = useNow(props.work.length > 0)
  const format = useFormat()
  const { t } = useTranslation()
  if (props.isDone) {
    return <StatusChip status="done" />
  }
  if (!props.started) {
    const waitingOn = props.ticket.dependsOn.filter((d) => !done.has(d))
    return (
      <Chip size="sm" variant="soft">
        {waitingOn.length > 0
          ? t('feature.graph.waitsFor', { tickets: waitingOn.join(', ') })
          : t('feature.graph.queued')}
      </Chip>
    )
  }
  if (!props.lane) {
    return null
  }
  const { step } = props.lane
  const { color, liveDot } = laneChip(props.lane, { live: props.live })
  const work = props.lane.tone === 'queued' ? undefined : props.work[0]
  return (
    <Chip color={color} size="sm" variant="soft">
      {liveDot && <LiveDot />}
      <Chip.Label>
        {t('feature.graph.where', {
          step,
          label: work ? workLabel(work, { now, format, t }) : laneLabel(props.lane, t),
        })}
      </Chip.Label>
    </Chip>
  )
}

export function WorkChip({ work }: { work: Work[] }) {
  const now = useNow(work.length > 0)
  const format = useFormat()
  const { t } = useTranslation()
  if (!work[0]) {
    return null
  }
  return (
    <Chip color="accent" size="sm" variant="soft">
      <LiveDot />
      <Chip.Label>{workLabel(work[0], { now, format, t })}</Chip.Label>
    </Chip>
  )
}
