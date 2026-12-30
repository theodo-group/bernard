import { StepId } from '@bernard/contracts/ids'
import type { Waiting } from '@bernard/contracts/record/snapshot'
import type { RunStatus } from '@bernard/telemetry/runs/summary'
import type { HumanAnswer } from '#viewer/shared/actions.ts'
import type { Snapshots } from '#viewer/shared/api.ts'

export type WaitAction = 'approve' | 'request-changes' | 'merged' | 'retry' | 'allow' | 'answer'

export function waitActions(
  waiting: Waiting | undefined,
  { superseded, ticket }: { superseded: boolean; ticket: string | undefined },
): WaitAction[] {
  if (waiting === undefined || superseded) {
    return []
  }
  if (waiting.on === 'retry') {
    return ticket === undefined || waiting.restored === undefined || waiting.restored.length === 0
      ? ['retry']
      : ['retry', 'allow']
  }
  if (waiting.on === 'answers') {
    return ['answer']
  }
  return [
    ...(waiting.accepts.includes('gate.approved') ? ['approve' as const] : []),
    ...(waiting.accepts.includes('gate.changesRequested') ? ['request-changes' as const] : []),
    ...(waiting.accepts.includes('pr.merged') ? ['merged' as const] : []),
  ]
}

const INBOX_ACTIONS: WaitAction[] = ['approve', 'request-changes', 'merged', 'retry']

export function enabledActions(
  actions: WaitAction[],
  { live, inbox, busy }: { live: boolean; inbox: boolean; busy: boolean },
): WaitAction[] {
  if (busy) {
    return []
  }
  if (!live) {
    return actions
  }
  return inbox ? actions.filter((action) => INBOX_ACTIONS.includes(action)) : []
}

export function retrySteps(waiting: Waiting | undefined, { ticket }: { ticket: string | undefined }): string[] {
  return ticket !== undefined && waiting?.on === 'retry' ? (waiting.retrySteps ?? []) : []
}

export function retryEvent(from?: string): { type: 'retry'; from?: StepId } {
  return from === undefined ? { type: 'retry' } : { type: 'retry', from: StepId.parse(from) }
}

export type AnswersWait = Extract<Waiting, { on: 'answers' }>

export function answersEvent(
  waiting: AnswersWait,
  given: Record<string, string>,
): Extract<HumanAnswer, { type: `decisions.${string}` }> {
  const answers = Object.fromEntries(
    waiting.decisions.map(({ id, choice }) => [id, given[id] === choice ? choice : (given[id] ?? choice).trim()]),
  )
  return waiting.decisions.every(({ id, choice }) => answers[id] === choice)
    ? { type: 'decisions.confirmed' }
    : { type: 'decisions.answered', answers }
}

export function canResume(
  status: RunStatus,
  { snapshots, superseded }: { snapshots: Snapshots; superseded: boolean },
): boolean {
  if (superseded) {
    return false
  }
  if (status === 'interrupted' || status === 'failed') {
    return true
  }
  return status === 'stalled' && Object.values(snapshots).every((snapshot) => snapshot.waiting === undefined)
}
