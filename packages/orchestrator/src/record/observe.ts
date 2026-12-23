import type { TicketActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import { FeatureRun } from '#orchestrator/feature/feature-run.ts'
import { type FreshStart, freshStartOf } from '#orchestrator/feature/fresh-start.ts'
import { idleRunner } from '#orchestrator/ports.ts'
import type { FeatureView } from '#orchestrator/status/feature-view.ts'
import { type Records, startOf } from './records.ts'

/**
 * The feature as its records leave it, without running anything or writing a line: fresh machines replay
 * every line, and a step the records leave without a result shows as running, with the human event it started on
 * when its record ends on one.
 */
export function observeFeature(options: {
  feature: FeatureName
  naming: BranchNaming
  records: Records
  createsIssues?: boolean
}): Promise<FeatureView> {
  return observed(options, (run) => run.view().withStartingEvents(options.records))
}

export function observeFreshStart(options: {
  actorId: TicketActorId
  naming: BranchNaming
  records: Records
  createsIssues?: boolean
}): Promise<FreshStart> {
  return observed({ ...options, feature: options.actorId.feature }, (run) =>
    freshStartOf(run.delivery, {
      actorId: options.actorId,
      baseBranchOf: (actorId) => run.actorOf(actorId).checkout()?.baseBranch,
    }),
  )
}

export async function observed<Read>(
  options: { feature: FeatureName; naming: BranchNaming; records: Records; createsIssues?: boolean },
  read: (run: FeatureRun) => Read,
): Promise<Read> {
  const { feature, naming, records, createsIssues = false } = options
  const run = new FeatureRun(
    { feature, naming, runner: idleRunner, append: async () => {} },
    { start: startOf(feature, records), records, observing: true, createsIssues },
  )
  run.start()
  try {
    await run.replayed()
    return read(run)
  } finally {
    run.stop()
  }
}
