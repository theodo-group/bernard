import type { FeatureName } from '@bernard/contracts/ids'
import type { Tracker, TrackerEvent } from '@bernard/contracts/tracker'
import type { FeatureRun } from '@bernard/orchestrator/record/record'
import { type FeatureView, featureView, trackerEvents } from '@bernard/orchestrator/status/status'
import { messageOf } from '#cli/errors.ts'
import type { PulseSession } from '#cli/session/pulse.ts'

/** One move of an issue, done or failed, as the run's trace keeps it. */
interface TrackerMove {
  trackerKey: string
  event: TrackerEvent
  status?: string
  error?: string
}

/**
 * Moves the feature's issues as the run goes on: each issue as its event maps, once per change of event. An
 * event the adapter maps to nothing moves nothing. A failed move is reported and not tried again until the event
 * changes, as an unwritten record line is (ADR-0017): the tracker mirrors the run, it does not drive it.
 */
export function trackerMirror(tracker: Tracker, { report }: { report: (move: TrackerMove) => void }) {
  const handled = new Map<string, TrackerEvent>()
  // One issue's moves are made one at a time, in order.
  const chains = new Map<string, Promise<void>>()
  /**
   * Moves each issue whose event changed since the last view. A view seen while records still replay moves
   * nothing: a resumed run moves each issue straight to where its records leave it.
   */
  const update = (view: FeatureView, { replaying }: { replaying: boolean }) => {
    if (replaying) {
      return
    }
    for (const { trackerKey, event } of trackerEvents(view)) {
      if (handled.get(trackerKey) === event) {
        continue
      }
      handled.set(trackerKey, event)
      const move = { trackerKey, event }
      const next = (chains.get(trackerKey) ?? Promise.resolve()).then(() =>
        tracker.move(trackerKey, event).then(
          (status) => {
            if (status !== undefined) {
              report({ ...move, status })
            }
          },
          (error: unknown) => report({ ...move, error: messageOf(error) }),
        ),
      )
      chains.set(trackerKey, next)
    }
  }
  return {
    update,
    /** The run's tracker step, at each tick of its loop: the feature's run as it stands, seen by `update`. */
    follow: (feature: FeatureName, run: Pick<FeatureRun, 'actor' | 'replaying'>) =>
      update(featureView(feature, run.actor.getSnapshot()), { replaying: run.replaying().length > 0 }),
    /** Settles once every move started so far is done. */
    settled: async () => {
      await Promise.all(chains.values())
    },
  }
}

export function mirrorOf({ tracker, trace, say }: PulseSession) {
  return tracker === undefined
    ? undefined
    : trackerMirror(tracker, {
        report: (move) => {
          trace({ type: 'tracker', ...move })
          if (move.error === undefined) {
            say(`${move.trackerKey}: moved to ${move.status} (${move.event})`)
          } else {
            say(`${move.trackerKey}: not moved (${move.event}): ${move.error}`)
          }
        },
      })
}
