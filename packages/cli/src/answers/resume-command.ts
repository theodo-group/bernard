import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import { literalGlob } from '@bernard/orchestrator/session/write-scope'
import type { GateEvent, WaitingView } from '@bernard/orchestrator/status/standing'
import { quote } from '#cli/runners/shell.ts'
import { EVENT_OPTIONS, flag } from './command-line-event.ts'

/**
 * How a waiting actor is answered: its decisions, each with its choice, then the `bernard resume` command for each
 * event it waits on. The command repeats `flags`, the ones the run to resume was given, after its feature.
 */
export function resumeLines(
  feature: FeatureName,
  { ticket, actor, flags }: { ticket: TicketId | undefined; actor: WaitingView; flags: string[] },
): string[] {
  const resume = (...event: string[]) => resumeCommand({ feature, ticket, flags }, ...event)
  if (actor.on === 'retry') {
    return [
      resume(flag('retry')),
      ...(ticket === undefined || actor.restored === undefined ? [] : [resume(...allowWords(actor.restored))]),
    ]
  }
  if (actor.on === 'answers') {
    return [
      ...actor.decisions.map(
        ({ id, question, choice, options }) =>
          `${id}: ${question} Chosen: ${choice}${options === undefined ? '' : ` (or ${options.join(', ')})`}`,
      ),
      resume(flag('decisions.confirmed')),
      resume(...actor.decisions.map(({ id }) => `--answer ${quoteForReading(id)}="<text>"`)),
    ]
  }
  // A run given --upstream-done completes the interactive steps itself: no command adds it.
  const linesFor: Record<GateEvent, string[]> = {
    'step.completed': flags.includes(flag('step.completed')) ? [] : [resume(flag('step.completed'))],
    'gate.approved': [resume(flag('gate.approved'))],
    'gate.changesRequested': [resume(flag('gate.changesRequested'))],
    'pr.merged': [resume(flag('pr.merged'))],
  }
  return actor.accepts.flatMap((event) => linesFor[event])
}

function allowWords(paths: string[]): string[] {
  return paths.map((path) => `--${EVENT_OPTIONS.allow.option} ${quoteForReading(literalGlob(path))}`)
}

/** The `bernard resume` command that sends `event`, each word of it already as the shell reads it, to the ticket. */
export function resumeCommand(
  { feature, ticket, flags }: { feature: FeatureName; ticket: TicketId | undefined; flags: string[] },
  ...event: string[]
): string {
  return [
    'bernard resume',
    ...[feature, ...flags].map(quoteForReading),
    ...(ticket ? ['-t', quoteForReading(ticket)] : []),
    ...event,
  ].join(' ')
}

/** A command-line word as the shell reads it back. A placeholder, such as `<dir>`, is for the reader to replace. */
function quoteForReading(word: string): string {
  return /^([\w./:=@,+-]+|<[\w-]+>)$/.test(word) ? word : quote(word)
}
