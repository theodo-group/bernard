import type { TicketActorId } from '@bernard/contracts/actor-id'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import type { FeatureName } from '@bernard/contracts/ids'
import { ticketBaseBranch } from '#orchestrator/feature/branch.ts'
import { type FreshStart, freshStartOf } from '#orchestrator/feature/fresh-start.ts'
import { idleRunner } from '#orchestrator/ports.ts'
import { type FeatureSnapshot, type FeatureView, featureView, snapshotOf } from '#orchestrator/status/status.ts'
import { launch, replayed } from './record.ts'
import type { Records } from './records.ts'
import { startOf } from './records.ts'
import { withStartingEvents } from './starting-events.ts'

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
  return observed(options, (snapshot) => withStartingEvents(featureView(options.feature, snapshot), options.records))
}

export function observeFreshStart(options: {
  actorId: TicketActorId
  naming: BranchNaming
  records: Records
  createsIssues?: boolean
}): Promise<FreshStart> {
  return observed({ ...options, feature: options.actorId.feature }, (snapshot) =>
    freshStartOf(snapshot.context, {
      actorId: options.actorId,
      baseBranchOf: (actorId) => {
        const child = snapshotOf(snapshot, actorId)
        return child === undefined ? undefined : ticketBaseBranch(child.context)
      },
    }),
  )
}

async function observed<Read>(
  options: { feature: FeatureName; naming: BranchNaming; records: Records; createsIssues?: boolean },
  read: (snapshot: FeatureSnapshot) => Read,
): Promise<Read> {
  const start = startOf(options.feature, options.records)
  const run = launch(
    { feature: options.feature, naming: options.naming, runner: idleRunner, append: async () => {} },
    { start, records: options.records, observing: true, createsIssues: options.createsIssues === true },
  )
  run.actor.start()
  try {
    await replayed(run)
    return read(run.actor.getSnapshot())
  } finally {
    run.actor.stop()
  }
}
