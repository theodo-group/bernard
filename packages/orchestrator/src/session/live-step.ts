import type { AttemptRef } from '@bernard/contracts/attempt-ref'
import { messageOf } from '#orchestrator/error-message.ts'
import { StepCrash, StepNotFoundError } from '#orchestrator/ports.ts'
import type { RecordReplay } from '#orchestrator/record/replay.ts'
import type { ScopeVerdict, Session, SessionOutcome, StepRun } from '#orchestrator/step/step.ts'

const sessionFields = ({ usage, model, tier, effort }: Session) => ({
  usage,
  ...(model !== undefined && { model }),
  ...(tier !== undefined && { tier }),
  ...(effort !== undefined && { effort }),
})

export async function runStep(
  replay: RecordReplay,
  {
    ref,
    work,
    signal,
  }: { ref: AttemptRef; work: (() => Promise<StepRun>) | undefined; signal: AbortSignal | undefined },
): Promise<SessionOutcome> {
  const { actorId, step, attempt } = ref
  const stoppedMessage = 'the run stopped while the step ran'
  if (work === undefined) {
    await replay.whileSettling(actorId, () =>
      replay.append(actorId, { kind: 'crash', step, attempt, error: stoppedMessage }),
    )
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
    await replay.append(actorId, {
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
  replay.progressed = true
  const { scopeCheck, ...outcome } = sessionOutcome
  await replay.whileSettling(actorId, () =>
    replay.append(actorId, {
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
  replay: RecordReplay,
  { ref, check, signal }: { ref: AttemptRef; check: () => Promise<ScopeVerdict>; signal: AbortSignal | undefined },
): Promise<ScopeVerdict> {
  const { actorId, step, attempt } = ref
  let verdict: ScopeVerdict
  try {
    verdict = await check()
  } catch (error) {
    if (signal?.aborted !== true) {
      await replay.whileSettling(actorId, () =>
        replay.append(actorId, { kind: 'scope', step, attempt, error: messageOf(error) }),
      )
    }
    throw error
  }
  if (signal?.aborted === true) {
    return verdict
  }
  replay.progressed = true
  await replay.whileSettling(actorId, () =>
    replay.append(actorId, {
      kind: 'scope',
      step,
      attempt,
      ...('restart' in verdict ? { restart: true as const } : { outcome: verdict }),
    }),
  )
  return verdict
}
