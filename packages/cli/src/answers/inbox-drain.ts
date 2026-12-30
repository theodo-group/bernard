import type { FeatureName } from '@bernard/contracts/ids'
import type { InboxAnswer } from '@bernard/contracts/record/inbox'
import type { FeatureRun } from '@bernard/orchestrator/record/record'
import { featureView, ticketSnapshot } from '@bernard/orchestrator/status/status'
import type { SentEvent } from '#cli/session/pulse.ts'
import { type Inbox, readAnswers, removeAnswer } from './inbox.ts'
import { actorsOf, stepWaitingOn } from './waits.ts'

type FeatureState = ReturnType<FeatureRun['actor']['getSnapshot']>

export interface Drain {
  featureRun: FeatureRun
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
    const reason = 'error' in file ? file.error : staleness(drain, { answer: file.answer, snapshot })
    if (reason !== undefined || 'error' in file) {
      removeAnswer(file.path)
      drain.warn(`answer ${file.id} dropped: ${reason}`)
      continue
    }
    const { path, answer } = file
    inbox.taking.add(path)
    drain.send({
      ...(answer.ticket !== undefined && { ticket: answer.ticket }),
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
  { feature }: Drain,
  { answer, snapshot }: { answer: InboxAnswer; snapshot: FeatureState },
): string | undefined {
  const { ticket, step, event } = answer
  const view = featureView(feature, snapshot)
  const named = actorsOf(view).find((actor) => actor.ticket === ticket)
  if (named === undefined) {
    return `feature ${feature} has no ticket ${ticket}`
  }
  if (stepWaitingOn(view, answer) !== step) {
    return `${named.name} no longer waits ${event.type === 'retry' ? `for a retry of ${step}` : `at its ${step} gate`}`
  }
  const target = ticket === undefined ? snapshot : ticketSnapshot(snapshot, ticket)
  if (target?.can(event) === true) {
    return undefined
  }
  return event.type === 'retry'
    ? `${named.name} cannot retry ${step}${event.from === undefined ? '' : ` from ${event.from}`}`
    : `the ${step} gate of ${named.name} takes no ${event.type}`
}
