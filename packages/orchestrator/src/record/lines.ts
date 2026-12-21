import type { StepRequest } from '#orchestrator/step/step.ts'
import type { RecordLine } from './layout.ts'
import type { StepAt } from './replay.ts'

type AttemptLine = Extract<RecordLine, { kind: 'result' | 'crash' | 'scope' }>

const isInterruption = (line: RecordLine) =>
  line.kind === 'event' && (line.event.type === 'block' || line.event.type === 'fresh')

const isAttempt = (line: RecordLine): line is AttemptLine =>
  line.kind === 'result' || line.kind === 'crash' || line.kind === 'scope'

export const replayKey = (request: StepRequest, name: string) =>
  request.laneOf === undefined ? name : `${name}/${request.step}`

// Unusual pattern: the lines of lanes interleave in the order they ended, so a lane looks its own attempt up wherever it is
// in the queue, and meets no line while none is its step's. A plain step meets the head.
export function lineFor(
  queue: RecordLine[],
  { at, request, kinds }: { at: StepAt; request: StepRequest; kinds: AttemptLine['kind'][] },
): RecordLine | undefined {
  if (request.laneOf === undefined) {
    return queue[0]
  }
  const own = queue.filter((line): line is AttemptLine => isAttempt(line) && line.step === at.step)
  return (
    own.find((line) => kinds.includes(line.kind) && line.attempt === at.attempt) ??
    own.find((line) => line.attempt > at.attempt) ??
    own[0]
  )
}

export function waitsForEvent(
  queue: RecordLine[],
  { at, request, kinds }: { at: StepAt; request: StepRequest; kinds: AttemptLine['kind'][] },
): boolean {
  const next = request.laneOf === undefined ? undefined : lineFor(queue, { at, request, kinds })
  return next !== undefined && queue.slice(0, queue.indexOf(next)).some((line) => line.kind === 'event')
}

export function interruptedByBlockOrFresh(queue: RecordLine[], { at, request }: { at: StepAt; request: StepRequest }) {
  const first =
    request.laneOf === undefined
      ? queue[0]
      : queue.find((line) => isInterruption(line) || (isAttempt(line) && line.step === at.step))
  return first !== undefined && isInterruption(first)
}

export function takeLine(queue: RecordLine[], line: RecordLine) {
  queue.splice(queue.indexOf(line), 1)
}
