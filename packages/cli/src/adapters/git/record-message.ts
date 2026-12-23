import type { ActorRef } from '@bernard/contracts/actor-ref'
import type { RecordLine } from '@bernard/orchestrator/record/layout'

export function recordMessage(ref: ActorRef, line: RecordLine): string {
  const of = ref.ticket ? ` of ticket ${ref.ticket}` : ''
  if (line.kind === 'start') {
    return `chore(pipeline): record the start of ${ref.feature}`
  }
  if (line.kind === 'result') {
    return `chore(pipeline): record ${line.step} #${line.attempt}${of}`
  }
  if (line.kind === 'crash') {
    return `chore(pipeline): record the crash of ${line.step} #${line.attempt}${of}`
  }
  if (line.kind === 'scope') {
    return `chore(pipeline): record the scope check of ${line.step} #${line.attempt}${of}`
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
