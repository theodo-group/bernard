import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { type FeatureName, StepId, type TicketId } from '@bernard/contracts/ids'
import { BLOCK } from '@bernard/contracts/step/step'
import { idleRunner } from '#orchestrator/ports.ts'
import { type FeatureRun, type LaunchOptions, launch, replayed } from '#orchestrator/record/record.ts'
import { type Records, startOf } from '#orchestrator/record/records.ts'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import {
  actorView,
  type FeatureView,
  featureView,
  insideGraph,
  stepOf,
  ticketSnapshot,
} from '#orchestrator/status/status.ts'
import { currentAttempt } from '#orchestrator/step/history.ts'
import { ticketRequest } from '#orchestrator/step/request.ts'
import { stepStateOf } from '#orchestrator/step/state.ts'
import type { StepRequest } from '#orchestrator/step/step.ts'

// Warning: the run this returns is started; the caller settles it and stops its actor.
export async function blockFeature(
  options: Omit<LaunchOptions, 'runner'> & {
    records: Records
    ticket?: TicketId | undefined
    reason: string
    refuse: (view: FeatureView) => string | undefined
  },
): Promise<{ run: FeatureRun; step: StepId | undefined }> {
  const { records, ticket, reason, refuse, ...launched } = options
  const run = launch(
    { ...launched, runner: idleRunner },
    { start: startOf(options.feature, records), records, observing: true },
  )
  run.actor.start()
  try {
    await replayed(run)
    const refused = refuse(featureView(options.feature, run.actor.getSnapshot()))
    if (refused !== undefined) {
      throw new Error(refused)
    }
    const event: HumanEvent = { type: 'block', reason }
    const step = stepOf(run.actor.getSnapshot(), ticket)
    await run.send(ticket === undefined ? event : { type: 'ticket', ticket, event })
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
  feature: FeatureName
  naming: BranchNaming
  records: Records
  ticket: TicketId
}): Promise<{ request: StepRequest; outOfScope: boolean; restored: string[] } | undefined> {
  const run = launch(
    { feature: options.feature, naming: options.naming, runner: idleRunner, append: async () => {} },
    { start: startOf(options.feature, options.records), records: options.records, observing: true },
  )
  run.actor.start()
  try {
    await replayed(run)
    const snapshot = ticketSnapshot(run.actor.getSnapshot(), options.ticket)
    const view = snapshot === undefined ? undefined : actorView(snapshot, insideGraph(snapshot.value))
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
      request: { ...request, attempt: currentAttempt(snapshot.context, step) },
      outOfScope: last?.restored !== undefined,
      restored: last?.restored ?? [],
    }
  } finally {
    run.actor.stop()
  }
}
