import type { TicketActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { TicketId } from '@bernard/contracts/ids'
import type { FreshReset } from '@bernard/orchestrator/feature/fresh-start'
import { observeFreshStart } from '@bernard/orchestrator/record/observe'
import type { Records } from '@bernard/orchestrator/record/records'
import { messageOf } from '#cli/errors.ts'
import { RecordError } from '#cli/records/records.ts'
import type { RunOptions } from '#cli/run/run.ts'
import type { Runner } from '#cli/runners/runner.ts'
import type { SentEvent } from './pulse.ts'
import type { Session } from './session.ts'

export async function freshStartEvent(
  session: Session,
  {
    options,
    naming,
    records,
    actorId,
  }: { options: RunOptions; naming: BranchNaming; records: Records; actorId: TicketActorId },
): Promise<SentEvent> {
  const start = await observeFreshStart({
    actorId,
    naming,
    records,
    createsIssues: session.createsIssues,
  }).catch((error: unknown) => {
    throw new RecordError(messageOf(error))
  })
  if ('refused' in start) {
    throw new RecordError(start.refused)
  }
  const afterSend = await confirmedResets(
    { runner: session.runner, ask: options.ask, yes: options.yes, say: session.say },
    { actorId, resets: start.resets },
  )
  return { actorId, event: { type: 'fresh' }, afterSend, holding: start.resets.map((reset) => reset.actorId.ticket) }
}

export async function confirmedResets(
  {
    runner,
    ask,
    yes,
    say,
  }: {
    runner: Pick<Runner, 'discard'>
    ask: ((question: string) => Promise<boolean>) | undefined
    yes: boolean
    say: (line: string) => void
  },
  { actorId, resets }: { actorId: TicketActorId; resets: FreshReset[] },
): Promise<() => Promise<void>> {
  const { feature, ticket } = actorId
  const others = resets.map((reset) => reset.actorId.ticket).filter((other) => other !== ticket)
  if (others.length > 0 && !yes) {
    const question = `Starting ticket ${ticket} afresh also resets the tickets that depend on it: ${others.join(', ')}. Go on? [y/N] `
    if (ask === undefined) {
      throw new RecordError(
        `starting ticket ${ticket} afresh also resets ${others.join(', ')}: pass --yes to go on without asking`,
      )
    }
    if (!(await ask(question))) {
      throw new RecordError(`${actorId.label} was not started afresh: nothing was reset`)
    }
  }
  return async () => {
    const done: TicketId[] = []
    for (const reset of resets) {
      try {
        await runner.discard(reset.actorId, reset.baseBranch)
      } catch (error) {
        throw new Error(
          `${reset.actorId.label} could not be reset${done.length === 0 ? '' : ` (${done.join(', ')} already was)`}: run \`bernard run ${feature} -t ${ticket} --fresh\` again once it is fixed: ${messageOf(error)}`,
        )
      }
      done.push(reset.actorId.ticket)
    }
    say(
      `feature ${feature}: ticket ${done.join(', ')} reset to ${done.length === 1 ? 'its base branch' : 'their base branches'}`,
    )
  }
}
