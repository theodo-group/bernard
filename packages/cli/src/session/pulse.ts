import { ActorRef } from '@bernard/contracts/actor-ref'
import type { StepId, TicketId } from '@bernard/contracts/ids'
import { ticketLands } from '@bernard/contracts/pipeline/pipeline'
import type { FeatureRun } from '@bernard/orchestrator/record/record'
import { shownProse } from '@bernard/orchestrator/shown-text'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import { activePaths, type FeatureView, featureView, stepOf, ticketSnapshot } from '@bernard/orchestrator/status/status'
import type { Inbox } from '#cli/answers/inbox.ts'
import { drainInbox } from '#cli/answers/inbox-drain.ts'
import { waitLines } from '#cli/answers/waits.ts'
import type { RunOptions, RunReport } from '#cli/run/run.ts'
import { ticketsToPark } from '#cli/runners/runner.ts'
import type { mirrorOf } from '#cli/trackers/mirror.ts'
import type { Session } from './session.ts'

export interface SentEvent {
  ticket?: TicketId
  event: HumanEvent
  beforeSend?: (() => Promise<void>) | undefined
  afterSend?: (() => Promise<void>) | undefined
  holding?: TicketId[] | undefined
}

export type PulseSession = Pick<Session, 'tracker' | 'runner' | 'fatal' | 'say' | 'trace' | 'warn'>
export type PulseOptions = Pick<RunOptions, 'feature' | 'resumeFlags' | 'upstreamDone'>

export interface Pulse {
  featureRun: FeatureRun
  session: PulseSession
  options: PulseOptions
  upstreamInteractive: StepId[]
  completed: Set<StepId>
  released: Set<string>
  parked: Set<TicketId>
  releasing: Promise<void>[]
  mirror: ReturnType<typeof mirrorOf>
  unsent: SentEvent | undefined
  inbox: Inbox
  ticketsTraced: boolean
  landing: number
  parking: number
  putting: number
  finish: (report: RunReport, fatal?: Error) => Promise<void>
}

type FeatureState = ReturnType<FeatureRun['actor']['getSnapshot']>

type Landing = Pick<Pulse, 'released' | 'releasing' | 'landing'> & {
  featureRun: Pick<FeatureRun, 'pipeline' | 'settled' | 'land'>
  session: Pick<Session, 'say' | 'trace'> & { runner: Pick<Session['runner'], 'release'> }
  options: Pick<RunOptions, 'feature'>
}

type Done = { context: Pick<FeatureState['context'], 'done' | 'tickets'> }

export function advance(pulse: Pulse) {
  const { featureRun, session, options } = pulse
  if (stopRun(pulse)) {
    return
  }
  const snapshot = featureRun.actor.getSnapshot()
  const sentEvent = sendUnsent(pulse, snapshot) || takeAnswer(pulse, snapshot)
  const sentStep = completeHumanSteps(pulse, snapshot)
  // WARNING: the snapshot predates the events this tick sent, whose record lines are not written yet: the next
  // tick decides, from a fresh one.
  if (sentEvent || sentStep) {
    return
  }
  // A resumed run replays the tickets step without tracing its end: the tickets are traced once known.
  if (!pulse.ticketsTraced && snapshot.context.tickets.length > 0) {
    pulse.ticketsTraced = true
    session.trace({ type: 'tickets', tickets: snapshot.context.tickets })
  }
  releaseDone(pulse, snapshot)
  parkIdle(pulse, snapshot)
  pulse.mirror?.follow(options.feature, featureRun)
  if (snapshot.status === 'done') {
    return void pulse.finish({ status: 'done', waiting: [] })
  }
  if (session.runner.busy() || pulse.landing > 0 || pulse.parking > 0 || pulse.putting > 0) {
    return
  }
  const stalled = { view: featureView(options.feature, snapshot), value: snapshot.value, error: snapshot.context.error }
  void pulse.finish({ status: 'stalled', waiting: stalledWaiting(pulse, stalled) })
}

function stopRun(pulse: Pulse): boolean {
  const { featureRun, session } = pulse
  const fatal = session.fatal()
  if (fatal !== undefined) {
    // Warning: a secret found while saving a step's out-of-scope patch is fatal before the step restores those
    // files: the run stops only once the working copy is no longer changing, or it would leave them in place.
    if (!session.runner.changingWorkingCopy()) {
      void pulse.finish({ status: 'stalled', waiting: [fatal.message] }, fatal)
    }
    return true
  }
  const divergence = featureRun.divergence()
  if (divergence !== undefined) {
    void pulse.finish({ status: 'stalled', waiting: [divergence.message] })
    return true
  }
  return false
}

function sendUnsent(pulse: Pulse, snapshot: FeatureState): boolean {
  const { unsent, featureRun } = pulse
  if (unsent === undefined || featureRun.replaying().length > 0 || featureRun.settling().length > 0) {
    return false
  }
  const { ticket, event } = unsent
  const target = ticket === undefined ? snapshot : ticketSnapshot(snapshot, ticket)
  if (!target?.can(event)) {
    return false
  }
  pulse.unsent = undefined
  prepareThenSend(pulse, unsent)
  return true
}

function takeAnswer(pulse: Pulse, snapshot: FeatureState): boolean {
  const { featureRun, session, options, inbox } = pulse
  return drainInbox(
    { featureRun, feature: options.feature, inbox, warn: session.warn, send: (sent) => prepareThenSend(pulse, sent) },
    snapshot,
  )
}

function prepareThenSend(pulse: Pulse, { ticket, event, beforeSend, afterSend, holding = [] }: SentEvent) {
  const { featureRun, session } = pulse
  const { say, trace } = session
  const to = ticket === undefined ? 'feature' : new ActorRef(pulse.options.feature, ticket).label
  // Warning: the actor takes the event as `send` is called; only its record line is written later, often
  // seconds later on a workspace first touched by this run. It is told now, and a line not written is warned.
  pulse.putting += 1
  let sent = false
  const work = async () => {
    await beforeSend?.()
    const step = stepOf(featureRun.actor.getSnapshot(), ticket)
    const recorded = featureRun.send(ticket === undefined ? event : { type: 'ticket', ticket, event })
    sent = true
    say(`${to}: ${event.type} sent from the command line`)
    trace({
      type: 'human',
      ...(ticket !== undefined && { ticket }),
      ...(step !== undefined && { step }),
      event: event.type,
    })
    recorded.catch((error: unknown) => session.warn(`${to}: ${event.type} not recorded: ${String(error)}`))
    await afterSend?.()
  }
  // Warning: a step the event aborts is left to the actor, and the steps it starts wait for `afterSend`: a working
  // copy reset under a live attempt would record a crash that the event, not the step, caused.
  void session.runner
    .holding(holding, work)
    .catch((error: unknown) => {
      void pulse.finish({
        status: 'stalled',
        waiting: [`${to}: ${event.type} ${sent ? 'sent, then failed:' : 'not sent:'} ${String(error)}`],
      })
    })
    .finally(() => {
      pulse.putting -= 1
    })
}

function completeHumanSteps(pulse: Pulse, snapshot: FeatureState): boolean {
  const { featureRun, session } = pulse
  let sent = false
  for (const path of activePaths(snapshot.value)) {
    const step = pulse.upstreamInteractive.find((id) => id === path.split('.')[0])
    if (step !== undefined && doneBeforehand(pulse, { path, step })) {
      pulse.completed.add(step)
      sent = true
      session.say(`${step}: done by a human beforehand, its documents are committed`)
      session.trace({ type: 'human', step, event: 'step.completed' })
      featureRun
        .send({ type: 'step.completed', outcome: { result: 'passed', decisions: [] } })
        .catch((error: unknown) => session.say(`${step}: ${String(error)}`))
    }
  }
  return sent
}

function doneBeforehand(pulse: Pulse, { path, step }: { path: string; step: StepId }): boolean {
  return (
    pulse.options.upstreamDone === true &&
    path.endsWith('with-human') &&
    !pulse.completed.has(step) &&
    !pulse.featureRun.replaying().includes('feature')
  )
}

export function releaseDone(pulse: Landing, snapshot: Done) {
  for (const ticket of snapshot.context.done) {
    if (pulse.released.has(ticket)) {
      continue
    }
    pulse.released.add(ticket)
    pulse.session.say(`${new ActorRef(pulse.options.feature, ticket).label}: DONE`)
    pulse.session.trace({ type: 'ticket.done', ticket })
    land(pulse, { ticket, snapshot })
  }
}

function land(pulse: Landing, { ticket, snapshot }: { ticket: TicketId; snapshot: Done }) {
  const { featureRun, session, options } = pulse
  // A ticket whose graph ends on `merge` landed its commits on its merge target inside that step (IDR steps-and-endings).
  const delivered = snapshot.context.tickets.find((t) => t.id === ticket)
  const lands = delivered !== undefined && ticketLands(featureRun.pipeline.delivery, delivered)
  // The ticket's last lines are committed in its workspace before the workspace stops.
  pulse.landing += 1
  pulse.releasing.push(
    featureRun
      .settled(ticket)
      .then(() => (lands ? featureRun.land(ticket) : undefined))
      .then(() => session.runner.release({ feature: options.feature, ticket }, { landed: lands }))
      .catch((error) => session.say(`release ${ticket} failed: ${error}`))
      .finally(() => {
        pulse.landing -= 1
      }),
  )
}

function parkIdle(pulse: Pulse, snapshot: FeatureState) {
  const { featureRun, session, options, unsent } = pulse
  // Warning: a step a human blocked while it ran still cleans its working copy up: its ticket parks once that is done.
  const busy = new Set([
    ...featureRun.replaying(),
    ...session.runner.stepping(),
    ...(unsent?.ticket === undefined ? [] : [unsent.ticket]),
  ])
  const { parked } = pulse
  for (const ticket of ticketsToPark(featureView(options.feature, snapshot), { parked, busy })) {
    // Warning: the ticket's last lines are committed in its workspace before it stops, or the commit would start it again.
    pulse.parking += 1
    pulse.releasing.push(
      featureRun
        .settled(ticket)
        .then(() => session.runner.park(options.feature, ticket))
        .catch((error) => session.say(`park ${ticket} failed: ${error}`))
        .finally(() => {
          pulse.parking -= 1
        }),
    )
  }
}

type Stall = Pick<Pulse, 'unsent'> & {
  featureRun: Pick<FeatureRun, 'replaying'>
  options: Pick<PulseOptions, 'feature' | 'resumeFlags'>
}

export function stalledWaiting(
  { unsent, featureRun, options }: Stall,
  { view, value, error }: { view: FeatureView; value: FeatureState['value']; error: string | undefined },
): string[] {
  const replaying = featureRun.replaying()
  // The human waits first, each with the command that answers it, then what no human answers.
  const waiting = [
    ...(unsent === undefined
      ? []
      : [`${unsent.event.type} not sent: ${new ActorRef(options.feature, unsent.ticket).label} never took it`]),
    ...waitLines(view, options.resumeFlags),
    ...(error === undefined ? [] : [shownProse(error)]),
    ...(replaying.length === 0 ? [] : [`records not replayed to the end: ${replaying.join(', ')}`]),
  ]
  return waiting.length > 0 ? waiting : [`feature: ${activePaths(value).join(', ')}`]
}
