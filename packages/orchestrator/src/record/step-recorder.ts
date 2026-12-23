import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { ReplayedCrash, type StepRecorder } from '#orchestrator/ports.ts'
import { checkStep, runStep } from '#orchestrator/session/live-step.ts'
import type { ScopeVerdict } from '#orchestrator/step/step.ts'
import { RecordDivergence } from './divergence.ts'
import { describeLine, type RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, replayKey, takeLine, waitsForEvent } from './lines.ts'
import { parked, type RecordReplay } from './replay.ts'

export function stepRecorder(replay: RecordReplay): StepRecorder {
  return {
    replaying: (request) => replay.observing || replay.queue(request.ref.actorId.name).length > 0,
    async run(request, { live: runLive, rejoin, ...options }) {
      const { ref } = request
      const { name } = ref.actorId
      while (waitsForEvent(replay.queue(name), { request, kinds: ['result', 'crash'] })) {
        await replay.eventTaken(name)
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(replay.queue(name), { request, kinds: ['result', 'crash'] })
      // A block or a fresh start interrupted the step: it has no result, and the machine takes that event next.
      if (interruptedByBlockOrFresh(replay.queue(name), request)) {
        return parked()
      }
      if (next !== undefined) {
        return replayStep(replay, { ref, next })
      }
      if (replay.observing) {
        return parked()
      }
      const key = replayKey(request, name)
      const stopped = !replay.progressed && !replay.live.has(key)
      replay.live.add(key)
      return runStep(replay, { ref, work: stopped ? rejoin : runLive, signal: options?.signal })
    },
    async check(request, { live: runLive, ...options }) {
      const { ref } = request
      const { name } = ref.actorId
      while (waitsForEvent(replay.queue(name), { request, kinds: ['scope'] })) {
        await replay.eventTaken(name)
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(replay.queue(name), { request, kinds: ['scope'] })
      if (interruptedByBlockOrFresh(replay.queue(name), request)) {
        return parked()
      }
      if (next !== undefined) {
        return replayScope(replay, { ref, next })
      }
      if (replay.observing) {
        return parked()
      }
      replay.live.add(replayKey(request, name))
      return checkStep(replay, { ref, check: runLive, signal: options?.signal })
    },
  }
}

interface Replayed {
  ref: AttemptRef
  next: RecordLine
}

function replayStep(replay: RecordReplay, { ref, next }: Replayed) {
  if ((next.kind === 'result' || next.kind === 'crash') && next.step === ref.step && next.attempt === ref.attempt) {
    takeLine(replay.queue(ref.actorId.name), next)
    if (next.kind === 'result') {
      replay.replayedResults.set(new AttemptRef(ref.actorId, next).key, replay.lineNumbers.get(next) ?? 0)
    }
    if (next.kind === 'crash') {
      throw new ReplayedCrash(next.error)
    }
    return {
      ...next.outcome,
      ...(next.scopeCheck !== undefined && { scopeCheck: next.scopeCheck }),
    }
  }
  throw divergedFromStep(replay, { ref, next })
}

function divergedFromStep(replay: RecordReplay, { ref, next }: Replayed) {
  const line = replay.lineNumbers.get(next) ?? 0
  const holds = `the record of ${ref.actorId.name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine runs ${ref.label}`
  const settled =
    next.kind === 'result' || next.kind === 'crash'
      ? {
          step: next.step,
          attempt: next.attempt,
          line: replay.replayedResults.get(new AttemptRef(ref.actorId, next).key),
        }
      : undefined
  return replay.diverge(
    settled?.line === undefined
      ? new RecordDivergence(holds, { record: ref.actorId.name, line, remove: false })
      : new RecordDivergence(
          `${holds}, and its line ${settled.line} already holds the result of ${AttemptRef.labelOf(settled)}: a resume that had not read line ${settled.line} ran the step again`,
          { record: ref.actorId.name, line: settled.line, remove: true },
        ),
  )
}

function replayScope(replay: RecordReplay, { ref, next }: Replayed): ScopeVerdict {
  if (next.kind === 'scope' && next.step === ref.step && next.attempt === ref.attempt) {
    takeLine(replay.queue(ref.actorId.name), next)
    if (next.error !== undefined) {
      throw new Error(next.error)
    }
    return next.outcome ?? { restart: true }
  }
  if (next.kind === 'result' && next.step === ref.step && next.attempt > ref.attempt) {
    return { restart: true }
  }
  const line = replay.lineNumbers.get(next) ?? 0
  throw replay.diverge(
    new RecordDivergence(
      `the record of ${ref.actorId.name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine checks the write scope of ${ref.label}`,
      { record: ref.actorId.name, line, remove: false },
    ),
  )
}
