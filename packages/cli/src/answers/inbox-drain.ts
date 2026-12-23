import { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureName } from '@bernard/contracts/ids'
import type { InboxAnswer } from '@bernard/contracts/record/inbox'
import type { FeatureRun } from '@bernard/orchestrator/feature/feature-run'
import { featureView, snapshotOf } from '@bernard/orchestrator/status/status'
import type { SentEvent } from '#cli/session/pulse.ts'
import { type Inbox, readAnswers, removeAnswer } from './inbox.ts'
import { actorsOf, stepWaitingOn } from './waits.ts'

type FeatureState = ReturnType<FeatureRun['actor']['getSnapshot']>

export interface Drain {
  featureRun: Pick<FeatureRun, 'replaying' | 'settling'>
  feature: FeatureName
  inbox: Inbox
  warn: (line: string) => void
  send: (sent: SentEvent) => void
}

export function drainInbox(drain: Drain, snapshot: FeatureState): boolean {
  const { featureRun, inbox } = drain
  if (featureRun.replaying().length > 0 || featureRun.settling().length > 0 || inbox.taking.size > 0) {
    return false
  }
  for (const file of readAnswers(inbox.folder)) {
    const { id, path } = file
    const drop = (reason: string) => {
      removeAnswer(path)
      drain.warn(`answer ${id} dropped: ${reason}`)
    }
    if ('error' in file) {
      drop(file.error)
      continue
    }
    const { answer } = file
    const actorId = ActorId.of(drain.feature, answer.ticket)
    const reason = staleness(actorId, { answer, snapshot })
    if (reason !== undefined) {
      drop(reason)
      continue
    }
    inbox.taking.add(path)
    drain.send({
      actorId,
      event: answer.event,
      afterSend: async () => {
        removeAnswer(path)
        inbox.taking.delete(path)
      },
    })
    return true
  }
  return false
}

function staleness(
  actorId: ActorId,
  { answer, snapshot }: { answer: InboxAnswer; snapshot: FeatureState },
): string | undefined {
  const { step, event } = answer
  const { feature, ticket } = actorId
  const view = featureView(snapshot)
  const named = actorsOf(view).find((actor) => actor.actorId.ticket === ticket)
  if (named === undefined) {
    return `feature ${feature} has no ticket ${ticket}`
  }
  if (stepWaitingOn(view, answer) !== step) {
    return `${actorId.label} no longer waits ${event.type === 'retry' ? `for a retry of ${step}` : `at its ${step} gate`}`
  }
  if (snapshotOf(snapshot, actorId)?.can(event) === true) {
    return undefined
  }
  return event.type === 'retry'
    ? `${actorId.label} cannot retry ${step}${event.from === undefined ? '' : ` from ${event.from}`}`
    : `the ${step} gate of ${actorId.label} takes no ${event.type}`
}
