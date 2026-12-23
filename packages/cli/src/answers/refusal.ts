import type { ActorId } from '@bernard/contracts/actor-id'
import { answersCheck, type HumanEvent } from '@bernard/orchestrator/status/answer'
import type { WaitingView } from '@bernard/orchestrator/status/standing'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import type { CommandLineEvent } from './command-line-event.ts'
import { resumeCommand, resumeLines } from './resume-command.ts'
import { actorsOf, crashed, describeActor, describeNamed, type NamedActor, waitLines } from './waits.ts'

type BlockEvent = Extract<HumanEvent, { type: 'block' }>

/**
 * Why `bernard resume` refuses the event, against where its actor stands: with the commands that fit, or with what
 * waits on a human when its actor waits on nothing. Undefined when the actor waits on the event.
 */
export function refusal(
  view: FeatureView,
  {
    sent,
    flags,
    driven = false,
  }: { sent: { ticket?: string; event: CommandLineEvent['event'] | BlockEvent }; flags: string[]; driven?: boolean },
): string | undefined {
  const waiting = waitLines(view, flags)
  const elsewhere =
    waiting.length === 0 ? '' : `. Waiting on a human:\n${waiting.map((line) => `  ${line}`).join('\n')}`
  const target = actorsOf(view, { driven }).find(({ actorId }) => actorId.ticket === sent.ticket)
  if (target === undefined) {
    return noTicketRefusal(view, { ticket: sent.ticket, elsewhere })
  }
  const { actorId, actor } = target
  if (sent.event.type === 'block') {
    return blockRefusal(view, { named: target, flags })
  }
  if (actor.state !== 'waiting') {
    const rerun = crashed(actor)
      ? `. \`${resumeCommand({ actorId: actorId.featureActorId, flags })}\` rejoins it when its supervisor still runs it, or runs it again`
      : ''
    return `${actorId.label} waits on no human: ${describeNamed(target, driven)}${rerun}${elsewhere}`
  }
  const commands = `. Answer it with:\n${resumeLines(actorId, { actor, flags })
    .map((line) => `  ${line}`)
    .join('\n')}`
  return waitingRefusal(actor, { actorId, event: sent.event, commands })
}

function waitingRefusal(
  actor: WaitingView,
  {
    actorId,
    event,
    commands,
  }: {
    actorId: ActorId
    event: Exclude<CommandLineEvent['event'] | BlockEvent, BlockEvent>
    commands: string
  },
): string | undefined {
  const { label } = actorId
  if (event.type === 'decisions.answered' && actor.on === 'answers') {
    const open = actor.decisions.map(({ id }) => id)
    return answersRefusal(event.answers, { open, said: label, commands })
  }
  if (event.type === 'decisions.confirmed' && actor.on === 'answers') {
    return undefined
  }
  if (event.type === 'retry' && actor.on === 'retry') {
    return event.from === undefined || actor.retrySteps?.includes(event.from) === true
      ? undefined
      : fromRefusal(actor, { label, from: event.from, commands })
  }
  if (event.type === 'allow' && actor.on === 'retry') {
    return actorId.ticket === undefined
      ? `the feature's steps take no allowance: it holds for one ticket, add --ticket${commands}`
      : undefined
  }
  const gate = gateRefusal(actor, { label, event, commands })
  if (gate !== undefined) {
    return gate.refusal
  }
  return `${label} waits for no ${EVENT_NOUNS[event.type]}: ${describeActor(actor)}${commands}`
}

function fromRefusal(
  { retrySteps: steps = [], graph }: Extract<WaitingView, { on: 'retry' }>,
  { label, from, commands }: { label: string; from: string; commands: string },
) {
  return steps.length === 0
    ? `${label} takes no --from: it offers no step to retry from${commands}`
    : `${from} is no run step of ${graph}: it has ${steps.join(', ')}${commands}`
}

function gateRefusal(
  actor: WaitingView,
  { label, event, commands }: { label: string; event: CommandLineEvent['event']; commands: string },
): { refusal: string | undefined } | undefined {
  const { type } = event
  if ((type !== 'gate.approved' && type !== 'gate.changesRequested' && type !== 'pr.merged') || actor.on !== 'human') {
    return undefined
  }
  if (actor.accepts.includes(type)) {
    return { refusal: undefined }
  }
  if (type === 'gate.changesRequested') {
    return {
      refusal: `the ${actor.step} gate of ${label} sends no change request back: the team acts on its review itself${commands}`,
    }
  }
  return undefined
}

function noTicketRefusal(
  view: FeatureView,
  { ticket, elsewhere }: { ticket: string | undefined; elsewhere: string },
): string {
  const tickets = view.tickets.map((other) => other.ticket)
  return tickets.length === 0
    ? `feature ${view.feature} has no tickets yet${elsewhere}`
    : `feature ${view.feature} has no ticket ${ticket}: its tickets are ${tickets.join(', ')}${elsewhere}`
}

function answersRefusal(
  answers: ReadonlyMap<string, string>,
  { open, said, commands }: { open: string[]; said: string; commands: string },
): string | undefined {
  const { unknown, unanswered } = answersCheck(open, answers.keys())
  if (unknown.length > 0) {
    return `${said} has no decision ${unknown.join(', ')}${commands}`
  }
  if (unanswered.length > 0) {
    return `${said} leaves decisions unanswered: ${unanswered.join(', ')}${commands}`
  }
  return undefined
}

function blockRefusal(
  view: FeatureView,
  { named: { actorId, actor }, flags }: { named: NamedActor; flags: string[] },
): string | undefined {
  const { label } = actorId
  if (actor.state === 'waiting' && actor.on === 'retry' && actor.reason !== undefined) {
    const commands = resumeLines(actorId, { actor, flags })
      .map((line) => `  ${line}`)
      .join('\n')
    return `${label} is already blocked, ${describeActor(actor)}. Revive it with:\n${commands}`
  }
  if (actorId.ticket !== undefined && actor.state === 'done') {
    return `${label} is DONE: nothing to block`
  }
  if (actorId.ticket !== undefined && actor.state === 'not started') {
    return `${label} has not started${actor.after.length > 0 ? `, it waits for ${actor.after.join(', ')}` : ''}: block the feature to hold it back`
  }
  if (actorId.ticket === undefined && actor.state === 'done' && view.tickets.every((other) => other.state === 'done')) {
    return `feature ${view.feature} has nothing left to block: every step is done`
  }
  return undefined
}

const EVENT_NOUNS: Record<CommandLineEvent['event']['type'], string> = {
  'gate.approved': 'approval',
  'gate.changesRequested': 'change request',
  'pr.merged': 'merged pull request',
  retry: 'retry',
  allow: 'allowance',
  'decisions.answered': 'answers',
  'decisions.confirmed': 'kept decisions',
}
