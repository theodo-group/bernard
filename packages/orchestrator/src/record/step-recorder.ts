import { AttemptRef } from '@bernard/contracts/attempt-ref'
import type { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import { ReplayedCrash, type StepRecorder } from '#orchestrator/ports.ts'
import { checkStep, runStep } from '#orchestrator/session/live-step.ts'
import type { ScopeVerdict } from '#orchestrator/step/step.ts'
import { RecordDivergence } from './divergence.ts'
import { describeLine, type RecordLine } from './layout.ts'
import { interruptedByBlockOrFresh, lineFor, waitsForEvent } from './lines.ts'
import { parked } from './parked.ts'

export function stepRecorder(run: FeatureRun): StepRecorder {
  return {
    replaying: (request) => run.observing || run.actorOf(request.ref.actorId).replaying,
    async run(request, { live: runLive, rejoin, ...options }) {
      const { ref } = request
      const actor = run.actorOf(ref.actorId)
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
        return replayStep(run, { ref, next })
      }
      if (run.observing) {
        return parked()
      }
      const stopped = !run.progressed && !actor.isLive(request)
      actor.goesLive(request)
      return runStep(run, { ref, work: stopped ? rejoin : runLive, signal: options?.signal })
    },
    async check(request, { live: runLive, ...options }) {
      const { ref } = request
      const actor = run.actorOf(ref.actorId)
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
        return replayScope(run, { ref, next })
      }
      if (run.observing) {
        return parked()
      }
      actor.goesLive(request)
      return checkStep(run, { ref, check: runLive, signal: options?.signal })
    },
  }
}

interface Replayed {
  ref: AttemptRef
  next: RecordLine
}

function replayStep(run: FeatureRun, { ref, next }: Replayed) {
  if ((next.kind === 'result' || next.kind === 'crash') && next.step === ref.step && next.attempt === ref.attempt) {
    run.actorOf(ref.actorId).take(next)
    if (next.kind === 'crash') {
      throw new ReplayedCrash(next.error)
    }
    return {
      ...next.outcome,
      ...(next.scopeCheck !== undefined && { scopeCheck: next.scopeCheck }),
    }
  }
  throw divergedFromStep(run, { ref, next })
}

function divergedFromStep(run: FeatureRun, { ref, next }: Replayed) {
  const actor = run.actorOf(ref.actorId)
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
  return run.diverge(
    settled?.line === undefined
      ? new RecordDivergence(holds, { record: ref.actorId.name, line, remove: false })
      : new RecordDivergence(
          `${holds}, and its line ${settled.line} already holds the result of ${AttemptRef.labelOf(settled)}: a resume that had not read line ${settled.line} ran the step again`,
          { record: ref.actorId.name, line: settled.line, remove: true },
        ),
  )
}

function replayScope(run: FeatureRun, { ref, next }: Replayed): ScopeVerdict {
  if (next.kind === 'scope' && next.step === ref.step && next.attempt === ref.attempt) {
    run.actorOf(ref.actorId).take(next)
    if (next.error !== undefined) {
      throw new Error(next.error)
    }
    return next.outcome ?? { restart: true }
  }
  if (next.kind === 'result' && next.step === ref.step && next.attempt > ref.attempt) {
    return { restart: true }
  }
  const line = run.actorOf(ref.actorId).lineNumber(next)
  throw run.diverge(
    new RecordDivergence(
      `the record of ${ref.actorId.name} diverges from the pipeline: its line ${line} holds ${describeLine(next)} where the machine checks the write scope of ${ref.label}`,
      { record: ref.actorId.name, line, remove: false },
    ),
  )
}
