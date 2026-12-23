import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { StepId } from '@bernard/contracts/ids'
import { BLOCK } from '@bernard/contracts/step/step'
import { idleRunner } from '#orchestrator/ports.ts'
import { type LaunchOptions, launch, replayed } from '#orchestrator/record/record.ts'
import { type Records, startOf } from '#orchestrator/record/records.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import { type FeatureView, featureView, snapshotOf, stepOf, viewOf } from '#orchestrator/status/status.ts'
import { currentAttempt } from '#orchestrator/step/history.ts'
import { ticketRequest } from '#orchestrator/step/request.ts'
import { stepStateOf } from '#orchestrator/step/state.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'
import { commandTo } from './feature-command.ts'
import type { FeatureRun } from './feature-run.ts'

// Warning: the run this returns is started; the caller settles it and stops its actor.
export async function blockFeature(
  options: Omit<LaunchOptions, 'runner' | 'feature'> & {
    actorId: ActorId
    records: Records
    reason: string
    refuse: (view: FeatureView) => string | undefined
  },
): Promise<{ run: FeatureRun; step: StepId | undefined }> {
  const { records, actorId, reason, refuse, ...launched } = options
  const run = launch(
    { ...launched, feature: actorId.feature, runner: idleRunner },
    { start: startOf(actorId.feature, records), records, observing: true },
  )
  run.actor.start()
  try {
    await replayed(run)
    const refused = refuse(featureView(run.actor.getSnapshot()))
    if (refused !== undefined) {
      throw new Error(refused)
    }
    const event: HumanEvent = { type: 'block', reason }
    const step = stepOf(run.actor.getSnapshot(), actorId)
    await run.send(commandTo(actorId, event))
    return { run, step }
  } catch (error) {
    run.actor.stop()
    throw error
  }
}

/**
 * The attempt that parked a ticket on a retry, as the records leave it: a request that reaches the ticket's working
 * copy, for that step and attempt, and whether the attempt wrote outside its scope. Undefined when the ticket waits
 * on no retry.
 */
export async function parkedAttempt(options: {
  actorId: ActorId
  naming: BranchNaming
  records: Records
}): Promise<{ request: StepRequest; outOfScope: boolean; restored: string[] } | undefined> {
  const run = launch(
    { feature: options.actorId.feature, naming: options.naming, runner: idleRunner, append: async () => {} },
    { start: startOf(options.actorId.feature, options.records), records: options.records, observing: true },
  )
  run.actor.start()
  try {
    await replayed(run)
    const snapshot = snapshotOf(run.actor.getSnapshot(), options.actorId)
    const view = snapshot === undefined ? undefined : viewOf(snapshot)
    if (snapshot === undefined || view?.state !== 'waiting' || view.on !== 'retry') {
      return undefined
    }
    if (view.step === BLOCK) {
      return undefined
    }
    const step = StepId.parse(view.step)
    const request = ticketRequest(snapshot.context, step)
    const { last } = stepStateOf(snapshot.context, step)
    return {
      request: {
        ...request,
        ref: new AttemptRef(options.actorId, { step, attempt: currentAttempt(snapshot.context, step) }),
      },
      outOfScope: last?.restored !== undefined,
      restored: last?.restored ?? [],
    }
  } finally {
    run.actor.stop()
  }
}
