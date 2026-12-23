import { StepId } from '@bernard/contracts/ids'
import { upstreamGraph } from '@bernard/contracts/pipeline/pipeline'
import { isInteractive } from '@bernard/contracts/step/step'
import type { FeatureRun } from '@bernard/orchestrator/feature/feature-run'
import { dropLeftovers, openInbox } from '#cli/answers/inbox.ts'
import { RunnerError } from '#cli/records/records.ts'
import type { RunReport } from '#cli/run/run.ts'
import { mirrorOf } from '#cli/trackers/mirror.ts'
import { machinesOf } from './machines.ts'
import { advance, type Pulse, type PulseOptions, type PulseSession, type SentEvent } from './pulse.ts'
import type { Session } from './session.ts'

export type DriveSession = PulseSession &
  Pick<Session, 'archive'> & {
    records: Pick<Session['records'], 'settled' | 'close'>
    telemetry: Pick<Session['telemetry'], 'machines'>
  }

/**
 * Takes the feature on until it is delivered, or until it waits on nothing but a human. A human event goes to its
 * actor once every record is replayed, so that the steps a stopped run left are recorded as crashes first, and once
 * the actor takes it.
 */
export function drive(
  featureRun: FeatureRun,
  {
    session,
    options,
    inbox,
    sent,
  }: { session: DriveSession; options: PulseOptions; inbox: string; sent?: SentEvent | undefined },
): Promise<RunReport> {
  const { machine, pipeline } = featureRun
  const { runner, trace, say } = session

  // The machines as XState defines them, and each actor's latest snapshot, for whoever follows the run.
  session.telemetry.machines(machinesOf(pipeline))

  const pulse: Pulse = {
    featureRun,
    session,
    options,
    upstreamInteractive: Object.entries(upstreamGraph(pipeline).steps)
      .filter(([, step]) => isInteractive(step))
      .map(([id]) => StepId.parse(id)),
    completed: new Set(),
    released: new Set(),
    parked: new Set(),
    releasing: [],
    // The issues move once every record is replayed: a resumed run moves each one straight to where its records
    // leave it.
    mirror: mirrorOf(session),
    unsent: sent,
    inbox: { folder: inbox, taking: new Set() },
    ticketsTraced: false,
    landing: 0,
    parking: 0,
    putting: 0,
    finish: async () => {},
  }
  openInbox(inbox)
  return new Promise<RunReport>((resolveRun, rejectRun) => {
    pulse.finish = async (report, fatal) => {
      clearInterval(tick)
      dropLeftovers(pulse.inbox, say)
      await featureRun.settled()
      await Promise.all(pulse.releasing)
      const pushed = await session.records.settled().then(
        () => true,
        (error) => {
          say(String(error))
          return false
        },
      )
      await session.records.close()
      await pulse.mirror?.settled()
      trace({ type: 'run.end', ...report, done: machine.getSnapshot().context.done })
      say(report.status === 'done' ? 'feature delivered' : `run stalled, waiting on:\n  ${report.waiting.join('\n  ')}`)
      const archived = await session.archive()
      if (report.status === 'done') {
        await runner
          .releaseFeature(options.feature, { archived, pushed })
          .catch((error) => say(`release of the feature failed: ${error}`))
      } else {
        await runner
          .parkFeature(options.feature, { archived })
          .catch((error) => say(`stop of the feature's working copies failed: ${error}`))
      }
      machine.stop()
      if (fatal !== undefined) {
        rejectRun(new RunnerError(fatal.message))
      } else {
        resolveRun(report)
      }
    }
    const tick = setInterval(() => advance(pulse), 1000)

    machine.start()
  })
}
