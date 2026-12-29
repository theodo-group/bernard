import type { AgentDecision } from '@bernard/contracts/handoffs/handoff'
import type { StepId, TicketId } from '@bernard/contracts/ids'
import type { StateName } from '@bernard/contracts/step/step'
import type { HumanEvent } from './answer.ts'

/** Where one pipeline actor stands, as `bernard status` shows it. */
export type ActorView =
  | { state: 'done' }
  | { state: 'not started'; after: TicketId[] }
  | { state: 'tracking' }
  | { state: 'running'; step: StepId; attempt: number; crashes: number; startedOn?: HumanEvent['type'] | undefined }
  | { state: 'left'; step: StepId; attempt: number; crashes: number; startedOn?: HumanEvent['type'] | undefined }
  | {
      state: 'queued'
      step: StepId
      attempt: number
      crashes: number
      place: number
      startedOn?: HumanEvent['type'] | undefined
    }
  | WaitingView

/** An actor that waits on a human: at a gate, on its decisions, or for a retry. */
export type WaitingView = { state: 'waiting'; step: StateName } & (
  | { on: 'human'; accepts: GateEvent[] }
  | { on: 'answers'; decisions: AgentDecision[] }
  | {
      on: 'retry'
      error?: string | undefined
      reason?: string | undefined
      restored?: string[] | undefined
      graph?: string | undefined
      retrySteps?: StepId[] | undefined
    }
)

/** The events a gate may wait on. */
export type GateEvent = Extract<
  HumanEvent['type'],
  'gate.approved' | 'gate.changesRequested' | 'pr.merged' | 'step.completed'
>

export function standing(view: ActorView, { driven }: { driven: boolean }): ActorView {
  if (driven) {
    return view
  }
  if (view.state === 'running') {
    return { ...view, state: 'left' }
  }
  if (view.state === 'queued') {
    const { step, attempt, crashes, startedOn } = view
    return { state: 'left', step, attempt, crashes, startedOn }
  }
  return view
}
