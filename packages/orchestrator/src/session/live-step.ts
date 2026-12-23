import type { ActorId } from '@bernard/contracts/actor-id'
import { messageOf } from '#orchestrator/error-message.ts'
import { StepCrash, StepNotFoundError } from '#orchestrator/ports.ts'
import type { RecordReplay, StepAt } from '#orchestrator/record/replay.ts'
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
    actorId,
    at,
    work,
    signal,
  }: { actorId: ActorId; at: StepAt; work: (() => Promise<StepRun>) | undefined; signal: AbortSignal | undefined },
): Promise<SessionOutcome> {
  const stoppedMessage = 'the run stopped while the step ran'
  if (work === undefined) {
    await replay.whileSettling(actorId, () => replay.append(actorId, { kind: 'crash', ...at, error: stoppedMessage }))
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
      ...at,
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
      ...at,
      outcome,
      ...(scopeCheck !== undefined && { scopeCheck }),
      ...(session !== undefined && sessionFields(session)),
    }),
  )
  return sessionOutcome
}

export async function checkStep(
  replay: RecordReplay,
  {
    actorId,
    at,
    check,
    signal,
  }: { actorId: ActorId; at: StepAt; check: () => Promise<ScopeVerdict>; signal: AbortSignal | undefined },
): Promise<ScopeVerdict> {
  let verdict: ScopeVerdict
  try {
    verdict = await check()
  } catch (error) {
    if (signal?.aborted !== true) {
      await replay.whileSettling(actorId, () =>
        replay.append(actorId, { kind: 'scope', ...at, error: messageOf(error) }),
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
      ...at,
      ...('restart' in verdict ? { restart: true as const } : { outcome: verdict }),
    }),
  )
  return verdict
}
