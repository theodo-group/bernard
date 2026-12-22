import type { StepId } from '@bernard/contracts/ids'
import { and } from 'xstate'

/**
 * `result` routes a step by what it just returned; `recorded` routes it by the outcome on record, once a human kept
 * every decision: the step does not run again, and its outcome and decisions are already recorded.
 */
type Guard = string | { type: string; params: Record<string, unknown> }

export type RouteFlavour = 'result' | 'recorded'

/** The routes a step takes on leaving `running`, `checking` or `settling`, from one table for both flavours. */
export function stepRoutes(
  flavour: RouteFlavour,
  options: { step: StepId; rerunClass: string | undefined; hasOnFail: boolean; lane: StepId | undefined },
): unknown[] {
  const { step, rerunClass, hasOnFail, lane } = options
  const act = (...types: string[]) => types.map((type) => ({ type, params: { step } }))
  const result = flavour === 'result'
  const recording = result ? act('recordOutcome', 'logDecisions') : []
  const forwardFailure =
    lane === undefined ? act('forwardFailure') : [{ type: 'forwardLaneFailure', params: { step, lane } }]
  const passed = lane === undefined ? act('clearFailuresOnPass') : [{ type: 'clearLaneFailure', params: { lane } }]
  const guardOf = <A extends Guard, B extends Guard>(resultGuard: A, recordedGuard: B): A | B =>
    result ? resultGuard : recordedGuard
  return [
    ...(result ? [{ guard: 'blockedOnDecisions', target: 'awaitingAnswers', actions: act('recordOutcome') }] : []),
    {
      guard: guardOf('resultBlocked', { type: 'stepBlocked', params: { step } }),
      target: 'blocked',
      actions: recording,
      description: 'blocked',
    },
    ...(rerunClass === undefined
      ? []
      : [
          {
            guard: and([
              guardOf(
                { type: 'outcomeFailedAs', params: { failureClass: rerunClass } },
                { type: 'failedAs', params: { step, failureClass: rerunClass } },
              ),
              { type: 'crashesLeft', params: { step } },
            ]),
            target: 'running',
            reenter: true,
            actions: [...recording, ...act('recordFailure'), ...forwardFailure, ...act('countRerun')],
          },
        ]),
    ...(hasOnFail
      ? []
      : [
          {
            guard: guardOf('resultFailed', { type: 'stepFailed', params: { step } }),
            target: 'failed',
            actions: [...recording, ...act('recordFailure'), ...forwardFailure],
          },
        ]),
    { target: 'completed', actions: [...recording, ...act('clearHumanInput'), ...passed] },
  ]
}
