import type { OpenQuestionId, StepId } from '@bernard/contracts/ids'
import type { Failure, StepContext, StepOutcome } from './step.ts'

export interface StepState {
  /** Crashed runs of the step. */
  crashes: number
  last?: StepOutcome | undefined
  /** A session whose scope check has not settled: its outcome and checkpoint; `afterFailedCheck` once the check failed. */
  session?: { outcome: StepOutcome; checkpoint: string; afterFailedCheck?: true } | undefined
  error?: string | undefined
  /** What a reviewer asked the step to change, cleared once the step has passed. */
  feedback?: string | undefined
  answers?: ReadonlyMap<OpenQuestionId, string> | undefined
  /** A lane's: how it ended, which a retry keeps and a new entry into the parallel step clears. */
  laneEnd?: 'passed' | 'failed' | undefined
  sharedCheckpoint?: string | undefined
  checkpointTaken?: true | undefined
  /** A lane's: the failures sent back inside the lane, which the failure that ended it leaves for the join. */
  failures?: Failure[] | undefined
}

export function stepStateOf(context: Pick<StepContext, 'steps'>, step: StepId): StepState {
  return context.steps[step] ?? { crashes: 0 }
}

export function withStepState(
  context: Pick<StepContext, 'steps'>,
  { step, ...change }: { step: StepId } & Partial<StepState>,
): StepContext['steps'] {
  return { ...context.steps, [step]: { ...stepStateOf(context, step), ...change } }
}
