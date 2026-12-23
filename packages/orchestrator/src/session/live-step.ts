import type { AttemptRef } from '@bernard/contracts/attempt-ref'
import { messageOf } from '#orchestrator/error-message.ts'
import type { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import { StepCrash, StepNotFoundError } from '#orchestrator/ports.ts'
import type { ScopeVerdict, Session, SessionOutcome, StepRun } from '#orchestrator/step/step.ts'

const sessionFields = ({ usage, model, tier, effort }: Session) => ({
  usage,
  ...(model !== undefined && { model }),
  ...(tier !== undefined && { tier }),
  ...(effort !== undefined && { effort }),
})

export async function runStep(
  run: FeatureRun,
  {
    ref,
    work,
    signal,
  }: { ref: AttemptRef; work: (() => Promise<StepRun>) | undefined; signal: AbortSignal | undefined },
): Promise<SessionOutcome> {
  const { step, attempt } = ref
  const actor = run.actorOf(ref.actorId)
  const stoppedMessage = 'the run stopped while the step ran'
  if (work === undefined) {
    await actor.whileSettling(() => actor.logRecord({ kind: 'crash', step, attempt, error: stoppedMessage }))
    throw new Error(stoppedMessage)
  }
  let ran: StepRun
  try {
    ran = await work()
  } catch (error) {
    if (signal?.aborted === true) {
      throw error
    }
    const thrown = error instanceof StepNotFoundError ? new Error(stoppedMessage) : error
    await actor.logRecord({
      kind: 'crash',
      step,
      attempt,
      error: messageOf(thrown),
      ...(error instanceof StepCrash && sessionFields(error.session)),
    })
    throw thrown
  }
  const { outcome: sessionOutcome, session } = ran
  if (signal?.aborted === true) {
    return sessionOutcome
  }
  run.progressed = true
  const { scopeCheck, ...outcome } = sessionOutcome
  await actor.whileSettling(() =>
    actor.logRecord({
      kind: 'result',
      step,
      attempt,
      outcome,
      ...(scopeCheck !== undefined && { scopeCheck }),
      ...(session !== undefined && sessionFields(session)),
    }),
  )
  return sessionOutcome
}

export async function checkStep(
  run: FeatureRun,
  { ref, check, signal }: { ref: AttemptRef; check: () => Promise<ScopeVerdict>; signal: AbortSignal | undefined },
): Promise<ScopeVerdict> {
  const { step, attempt } = ref
  const actor = run.actorOf(ref.actorId)
  let verdict: ScopeVerdict
  try {
    verdict = await check()
  } catch (error) {
    if (signal?.aborted !== true) {
      await actor.whileSettling(() => actor.logRecord({ kind: 'scope', step, attempt, error: messageOf(error) }))
    }
    throw error
  }
  if (signal?.aborted === true) {
    return verdict
  }
  run.progressed = true
  await actor.whileSettling(() =>
    actor.logRecord({
      kind: 'scope',
      step,
      attempt,
      ...('restart' in verdict ? { restart: true as const } : { outcome: verdict }),
    }),
  )
  return verdict
}
