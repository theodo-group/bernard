import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import type { TicketId } from '@bernard/contracts/ids'
import type { InboxEvent } from '@bernard/contracts/record/inbox'
import type { StateName } from '@bernard/contracts/step/step'
import { literalGlob } from '@bernard/orchestrator/session/write-scope'
import { shownPath, shownProse } from '@bernard/orchestrator/shown-text'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import { type ActorView, standing, type WaitingView } from '@bernard/orchestrator/status/standing'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import { resumeLines } from './resume-command.ts'

/** Where one actor stands, as `bernard status` words it. */
export function describeActor(actor: ActorView, driven = false): string {
  const view = standing(actor, { driven })
  if (view.state === 'done') {
    return 'DONE'
  }
  if (view.state === 'not started') {
    return view.after.length > 0 ? `not started, after ${view.after.join(', ')}` : 'not started'
  }
  if (view.state === 'tracking') {
    return 'tracking its tickets in the tracker'
  }
  if (view.state === 'running') {
    const crashes = view.crashes > 0 ? ` (${view.crashes} crash${view.crashes > 1 ? 'es' : ''})` : ''
    return `${AttemptRef.labelOf(view)} in progress${crashes}`
  }
  if (view.state === 'left') {
    return describeLeft(view)
  }
  return describeWaiting(view)
}

function describeLeft(actor: Extract<ActorView, { state: 'left' }>): string {
  const after = actor.startedOn === undefined ? '' : ` after its ${STARTING_NOUNS[actor.startedOn]}`
  const crashes = actor.crashes > 0 ? ` (${actor.crashes} crash${actor.crashes > 1 ? 'es' : ''})` : ''
  return `${AttemptRef.labelOf(actor)} left by a stopped run${after}, no result recorded${crashes}`
}

function describeWaiting(actor: WaitingView): string {
  if (actor.on === 'human') {
    return `waiting on a human at ${actor.step}`
  }
  if (actor.on === 'answers') {
    return `waiting on the decisions of ${actor.step}`
  }
  if (actor.reason !== undefined) {
    return `${actor.step} blocked by a human: ${shownProse(actor.reason)}`
  }
  return `${actor.step} waiting for a retry${actor.error === undefined ? '' : `: ${shownProse(actor.error)}`}`
}

/**
 * Where the feature's own steps and each of its tickets stand, as `bernard status` words it, with the lines that
 * answer each one waiting on a human under it.
 */
export function actorLines(
  view: FeatureView,
  { flags, driven = false }: { flags: string[]; driven?: boolean },
): string[] {
  return linesOf(actorsOf(view, { driven }), { flags, driven })
}

export interface WaitChoice {
  label: string
  ticket?: TicketId
  answer:
    | { type: 'gate.approved' | 'gate.changesRequested' | 'pr.merged' | 'retry' }
    | { type: 'allow'; paths: string[] }
    | { type: 'decisions.confirmed' }
    | { type: 'decisions.answered'; decisions: Extract<WaitingView, { on: 'answers' }>['decisions'] }
}

export function waitChoices(view: FeatureView): WaitChoice[] {
  return actorsOf(view).flatMap(({ actorId, actor }): WaitChoice[] => {
    const { label, ticket } = actorId
    if (actor.state !== 'waiting') {
      return []
    }
    const at = ticket === undefined ? {} : { ticket }
    if (actor.on === 'retry') {
      return [
        { ...at, label: `${label}: retry ${actor.step}`, answer: { type: 'retry' } },
        ...(ticket === undefined || actor.restored === undefined
          ? []
          : [
              {
                ...at,
                label: `${label}: allow ${actor.restored.map(shownPath).join(', ')} and retry ${actor.step}`,
                answer: { type: 'allow' as const, paths: actor.restored.map(literalGlob) },
              },
            ]),
      ]
    }
    if (actor.on === 'answers') {
      return [
        { ...at, label: `${label}: keep every decision of ${actor.step}`, answer: { type: 'decisions.confirmed' } },
        {
          ...at,
          label: `${label}: answer the decisions of ${actor.step}`,
          answer: { type: 'decisions.answered', decisions: actor.decisions },
        },
      ]
    }
    // --upstream-done completes every interactive upstream step of the run, not the one picked: it stays a flag.
    const labels: Record<'gate.approved' | 'gate.changesRequested' | 'pr.merged', string> = {
      'gate.approved': `${label}: approve ${actor.step}`,
      'gate.changesRequested': `${label}: request changes on ${actor.step}`,
      'pr.merged': `${label}: the pull request of ${actor.step} is merged`,
    }
    return actor.accepts.flatMap((type) =>
      type === 'step.completed' ? [] : [{ ...at, label: labels[type], answer: { type } }],
    )
  })
}

/** The actors of a stalled run that wait on a human, as {@link actorLines} draws them. */
export function waitLines(view: FeatureView, flags: string[]): string[] {
  return linesOf(
    actorsOf(view).filter(({ actor }) => actor.state === 'waiting'),
    { flags },
  )
}

function linesOf(rows: NamedActor[], { flags, driven = false }: { flags: string[]; driven?: boolean }): string[] {
  const width = Math.max(0, ...rows.map(({ actorId }) => actorId.label.length))
  return rows.flatMap((named) => {
    const { actorId, actor } = named
    return [
      `${actorId.label.padEnd(width)}  ${describeNamed(named, driven)}`,
      ...(actor.state === 'waiting'
        ? resumeLines(actorId, { actor, flags }).map((line) => `${' '.repeat(width + 2)}${line}`)
        : []),
    ]
  })
}

export function rerunQuestion(view: FeatureView, ticket: TicketId | undefined): string | undefined {
  const target = actorsOf(view).find(({ actorId }) => actorId.ticket === ticket)
  if (target === undefined || !crashed(target.actor)) {
    return undefined
  }
  const { actorId, actor } = target
  return `${actorId.label}: ${describeActor(actor)}.\nRejoin or run ${AttemptRef.labelOf(actor)} again? [Y/n] `
}

export function stepWaitingOn(
  view: FeatureView,
  { ticket, event }: { ticket?: TicketId | undefined; event: InboxEvent },
): StateName | undefined {
  const actor = actorsOf(view).find(({ actorId }) => actorId.ticket === ticket)?.actor
  const on = event.type === 'retry' ? 'retry' : 'human'
  return actor?.state === 'waiting' && actor.on === on ? actor.step : undefined
}

export function crashed(actor: ActorView): actor is Extract<ActorView, { state: 'left' }> {
  return actor.state === 'left' && actor.startedOn !== undefined
}

const STARTING_NOUNS: Record<HumanEvent['type'], string> = {
  'gate.approved': 'approval',
  'gate.changesRequested': 'change request',
  'pr.merged': 'merged pull request',
  'step.completed': 'completion',
  'decisions.answered': 'answers',
  'decisions.confirmed': 'kept decisions',
  retry: 'retry',
  allow: 'allowance',
  block: 'block',
  fresh: 'fresh start',
}

/** One pipeline actor of a feature, which `bernard status` names by the label of its id: `the feature` or `ticket <id>`. */
export interface NamedActor {
  actorId: ActorId
  actor: ActorView
  delivering: boolean
}

export function describeNamed({ actor, delivering }: NamedActor, driven = false): string {
  return delivering && actor.state === 'done' ? 'its own steps are done' : describeActor(actor, driven)
}

/** The feature's own actor, then each ticket's, each as it stands: a running step no process drives is left. */
export function actorsOf(view: FeatureView, { driven = false }: { driven?: boolean } = {}): NamedActor[] {
  const delivering = view.delivering === true || view.tickets.some(({ state }) => state !== 'done')
  return [
    { actorId: new ActorId(view.feature), actor: standing(view.upstream, { driven }), delivering },
    ...view.tickets.map(({ ticket, ...actor }) => ({
      actorId: ActorId.forTicket(view.feature, ticket),
      actor: standing(actor, { driven }),
      delivering: false,
    })),
  ]
}
