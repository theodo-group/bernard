import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { ReplayedCrash, type StepRecorder } from '#orchestrator/ports.ts'
import { checkStep, runStep } from '#orchestrator/session/live-step.ts'
import type { ScopeVerdict } from '#orchestrator/step/step.ts'
import { RecordDivergence } from './divergence.ts'
import { describeLine, type RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, waitsForEvent } from './lines.ts'
import { parked } from './parked.ts'
import type { RecordReplay } from './replay.ts'

export function stepRecorder(replay: RecordReplay): StepRecorder {
  return {
    replaying: (request) => replay.observing || replay.actorOf(request.ref.actorId).replaying,
    async run(request, { live: runLive, rejoin, ...options }) {
      const { ref } = request
      const actor = replay.actorOf(ref.actorId)
      while (waitsForEvent(actor.pending, { request, kinds: ['result', 'crash'] })) {
        await actor.eventTaken()
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(actor.pending, { request, kinds: ['result', 'crash'] })
      // A block or a fresh start interrupted the step: it has no result, and the machine takes that event next.
      if (interruptedByBlockOrFresh(actor.pending, request)) {
        return parked()
      }
      if (next !== undefined) {
        return replayStep(replay, { ref, next })
      }
      if (replay.observing) {
        return parked()
      }
      const stopped = !replay.progressed && !actor.isLive(request)
      actor.goesLive(request)
      return runStep(replay, { ref, work: stopped ? rejoin : runLive, signal: options?.signal })
    },
    async check(request, { live: runLive, ...options }) {
      const { ref } = request
      const actor = replay.actorOf(ref.actorId)
      while (waitsForEvent(actor.pending, { request, kinds: ['scope'] })) {
        await actor.eventTaken()
        if (options.signal?.aborted === true) {
          return parked()
        }
      }
      const next = lineFor(actor.pending, { request, kinds: ['scope'] })
      if (interruptedByBlockOrFresh(actor.pending, request)) {
        return parked()
      }
      if (next !== undefined) {
        return replayScope(replay, { ref, next })
      }
      if (replay.observing) {
        return parked()
      }
      actor.goesLive(request)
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
    replay.actorOf(ref.actorId).take(next)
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
  const actor = replay.actorOf(ref.actorId)
  const line = actor.lineNumber(next)
  const holds = `the record of ${ref.actorId.name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine runs ${ref.label}`
  const settled =
    next.kind === 'result' || next.kind === 'crash'
      ? {
          step: next.step,
          attempt: next.attempt,
          line: actor.replayedResultLine(next),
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
    replay.actorOf(ref.actorId).take(next)
    if (next.error !== undefined) {
      throw new Error(next.error)
    }
    return next.outcome ?? { restart: true }
  }
  if (next.kind === 'result' && next.step === ref.step && next.attempt > ref.attempt) {
    return { restart: true }
  }
  const line = replay.actorOf(ref.actorId).lineNumber(next)
  throw replay.diverge(
    new RecordDivergence(
      `the record of ${ref.actorId.name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine checks the write scope of ${ref.label}`,
      { record: ref.actorId.name, line, remove: false },
    ),
  )
}
