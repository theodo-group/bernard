import type { ActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { BLOCK } from '@bernard/contracts/step/step'
import { idleRunner } from '#orchestrator/ports.ts'
import { observed } from '#orchestrator/record/observe.ts'
import { type Records, startOf } from '#orchestrator/record/records.ts'
import type { FeatureView } from '#orchestrator/status/feature-view.ts'
import { currentAttempt } from '#orchestrator/step/history.ts'
import { ticketRequest } from '#orchestrator/step/request.ts'
import { stepStateOf } from '#orchestrator/step/state.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import { commandTo } from './feature-command.ts'
import { FeatureRun, type LaunchOptions } from './feature-run.ts'

// Warning: the run this returns is started; the caller settles it and stops it.
export async function blockFeature(
  options: Omit<LaunchOptions, 'runner' | 'feature'> & {
    actorId: ActorId
    records: Records
    reason: string
    refuse: (view: FeatureView) => string | undefined
  },
): Promise<{ run: FeatureRun; step: StepId | undefined }> {
  const { records, actorId, reason, refuse, ...launched } = options
  const run = new FeatureRun(
    { ...launched, feature: actorId.feature, runner: idleRunner },
    { start: startOf(actorId.feature, records), records, observing: true },
  )
  run.start()
  try {
    await run.replayed()
    const refused = refuse(run.view())
    if (refused !== undefined) {
      throw new Error(refused)
    }
    const step = run.actorOf(actorId).step
    await run.send(commandTo(actorId, { type: 'block', reason }))
    return { run, step }
  } catch (error) {
    run.stop()
    throw error
  }
}

/**
 * The attempt that parked a ticket on a retry, as the records leave it: a request that reaches the ticket's working
 * copy, for that step and attempt, and whether the attempt wrote outside its scope. Undefined when the ticket waits
 * on no retry.
 */
export function parkedAttempt(options: {
  actorId: ActorId
  naming: BranchNaming
  records: Records
}): Promise<{ request: StepRequest; outOfScope: boolean; restored: string[] } | undefined> {
  const { actorId } = options
  return observed({ ...options, feature: actorId.feature }, (run) => {
    const { snapshot, view } = run.actorOf(actorId)
    if (snapshot === undefined || view?.state !== 'waiting' || view.on !== 'retry' || view.step === BLOCK) {
      return undefined
    }
    const step = StepId.parse(view.step)
    const { last } = stepStateOf(snapshot.context, step)
    return {
      request: {
        ...ticketRequest(snapshot.context, step),
        ref: new AttemptRef(actorId, { step, attempt: currentAttempt(snapshot.context, step) }),
      },
      outOfScope: last?.restored !== undefined,
      restored: last?.restored ?? [],
    }
  })
}
