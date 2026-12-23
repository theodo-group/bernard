import type { TicketId } from '@bernard/contracts/ids'
import { inScope } from '@bernard/orchestrator/session/write-scope'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import type { HumanAnswer } from '@bernard/viewer/shared/actions'
import { commandLineEvent } from './command-line-event.ts'
import { refusal } from './refusal.ts'
import { actorsOf } from './waits.ts'

export function answerRefusal(
  view: FeatureView,
  { ticket, answer, flags }: { ticket: TicketId | undefined; answer: HumanAnswer; flags: string[] },
): string | undefined {
  const refused = refusal(view, { sent: commandLineEvent(ticket, answer), flags })
  if (refused !== undefined || answer.type !== 'allow') {
    return refused
  }
  const target = actorsOf(view).find(({ actorId }) => actorId.ticket === ticket)
  const actor = target?.actor
  const restored = actor?.state === 'waiting' && actor.on === 'retry' ? (actor.restored ?? []) : []
  const unrestored = answer.paths.filter((glob) => !restored.some((path) => inScope(path, glob)))
  return unrestored.length > 0 ? `${target?.actorId.label}: its step restored no ${unrestored.join(', ')}` : undefined
}
