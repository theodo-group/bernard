import { TICKETS_STEP } from '@bernard/contracts/step/step'
import type { Attempt, RunView } from '#viewer/src/run/derive.ts'
import { laneNameOf } from './lane.ts'

export function inputAttempts(view: RunView, attempt: Attempt): Attempt[] {
  const earlier = view.attempts.slice(0, view.attempts.indexOf(attempt))
  const before = earlier.filter((one) => one.ticket === attempt.ticket)
  if (attempt.failures?.length) {
    return attempt.failures
      .map(({ step }) => before.findLast((one) => one.step === step.id && one.attempt === step.attempt))
      .filter((one) => one !== undefined)
      .filter(hasHandoff)
  }
  const laneIn = (one: Attempt) => laneNameOf(view, one)
  const isSibling = (one: Attempt) =>
    one.laneOf !== undefined && one.laneOf === attempt.laneOf && laneIn(one) !== laneIn(attempt)
  const handed = before.filter((one) => hasHandoff(one) && endedBefore(one, attempt) && !isSibling(one))
  const last = handed.at(-1)
  if (last === undefined) {
    const ticketsAttempt = earlier.findLast(
      (one) => one.ticket === undefined && one.step === TICKETS_STEP && hasHandoff(one),
    )
    return attempt.ticket === undefined || ticketsAttempt === undefined ? [] : [ticketsAttempt]
  }
  if (last.laneOf === undefined || last.laneOf === attempt.laneOf) {
    return [last]
  }
  const lanes = new Map(handed.filter((one) => one.laneOf === last.laneOf).map((one) => [laneIn(one), one]))
  return [...lanes.values()]
}

const hasHandoff = ({ handoff }: Attempt) => handoff !== undefined && Object.keys(handoff).length > 0

const endedBefore = (one: Attempt, attempt: Attempt) => one.endedAt !== undefined && one.endedAt <= attempt.startedAt
