import type { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { messageOf } from '#orchestrator/error-message.ts'
import type { Session, StepOutcome, StepRequest, StepRun } from '#orchestrator/step/step.ts'
import type { RecordLine } from './layout.ts'

export type AttemptLine = Extract<RecordLine, { kind: 'result' | 'crash' | 'scope' }>

const isInterruption = (line: RecordLine) =>
  line.kind === 'event' && (line.event.type === 'block' || line.event.type === 'fresh')

const isAttempt = (line: RecordLine): line is AttemptLine =>
  line.kind === 'result' || line.kind === 'crash' || line.kind === 'scope'

// Unusual pattern: the lines of lanes interleave in the order they ended, so a lane looks its own attempt up wherever it is
// in the queue, and meets no line while none is its step's. A plain step meets the head.
export function lineFor(
  queue: readonly RecordLine[],
  { request, kinds }: { request: StepRequest; kinds: AttemptLine['kind'][] },
): RecordLine | undefined {
  if (request.laneOf === undefined) {
    return queue[0]
  }
  const { ref } = request
  const own = queue.filter((line): line is AttemptLine => isAttempt(line) && line.step === ref.step)
  return (
    own.find((line) => kinds.includes(line.kind) && line.attempt === ref.attempt) ??
    own.find((line) => line.attempt > ref.attempt) ??
    own[0]
  )
}

export function waitsForEvent(
  queue: readonly RecordLine[],
  { request, kinds }: { request: StepRequest; kinds: AttemptLine['kind'][] },
): boolean {
  const next = request.laneOf === undefined ? undefined : lineFor(queue, { request, kinds })
  return next !== undefined && queue.slice(0, queue.indexOf(next)).some((line) => line.kind === 'event')
}

export function interruptedByBlockOrFresh(queue: readonly RecordLine[], request: StepRequest) {
  const first =
    request.laneOf === undefined
      ? queue[0]
      : queue.find((line) => isInterruption(line) || (isAttempt(line) && line.step === request.ref.step))
  return first !== undefined && isInterruption(first)
}

export const crashLine = (
  { step, attempt }: AttemptRef,
  { error, session }: { error: unknown; session?: Session | undefined },
): RecordLine => ({
  kind: 'crash',
  step,
  attempt,
  error: messageOf(error),
  ...(session !== undefined && sessionFields(session)),
})

export function resultLine({ step, attempt }: AttemptRef, { outcome: ended, session }: StepRun): RecordLine {
  const { scopeCheck, ...outcome } = ended
  return {
    kind: 'result',
    step,
    attempt,
    outcome,
    ...(scopeCheck !== undefined && { scopeCheck }),
    ...(session !== undefined && sessionFields(session)),
  }
}

export const scopeLine = (
  { step, attempt }: AttemptRef,
  settled: { error: string } | { restart: true } | { outcome: StepOutcome },
): RecordLine => ({ kind: 'scope', step, attempt, ...settled })

const sessionFields = ({ usage, model, tier, effort }: Session) => ({
  usage,
  ...(model !== undefined && { model }),
  ...(tier !== undefined && { tier }),
  ...(effort !== undefined && { effort }),
})
