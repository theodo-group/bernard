import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { RecordLine } from '@bernard/orchestrator/record/layout'

export function recordMessage(actorId: ActorId, line: RecordLine): string {
  const of = actorId.ticket ? ` of ticket ${actorId.ticket}` : ''
  if (line.kind === 'start') {
    return `chore(pipeline): record the start of ${actorId.feature}`
  }
  if (line.kind === 'result') {
    return `chore(pipeline): record ${AttemptRef.labelOf(line)}${of}`
  }
  if (line.kind === 'crash') {
    return `chore(pipeline): record the crash of ${AttemptRef.labelOf(line)}${of}`
  }
  if (line.kind === 'scope') {
    return `chore(pipeline): record the scope check of ${AttemptRef.labelOf(line)}${of}`
  }
  if (line.kind === 'event') {
    return `chore(pipeline): record ${line.event.type}${of}`
  }
  if (line.kind === 'landed') {
    return `chore(pipeline): record the landing of ticket ${line.ticket}`
  }
  if (line.kind === 'tracked') {
    return `chore(pipeline): record the tracker key ${line.trackerKey} of ticket ${line.ticket}`
  }
  return `chore(pipeline): record a decision at ${line.decision.step}${of}`
}
