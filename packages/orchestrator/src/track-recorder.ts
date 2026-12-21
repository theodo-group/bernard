import { StepId } from '@bernard/contracts/ids'
import { messageOf } from './error-message.ts'
import type { TrackedKeys, TrackLive, TrackRecorder } from './ports.ts'
import type { RecordLine } from './record/layout.ts'
import { FEATURE, parked, type RecordReplay } from './record/replay.ts'
import type { TicketRef } from './ticket-ref.ts'

const TRACKING = StepId.parse('tracking')

export function trackRecorder(
  replay: RecordReplay,
  { live = async () => {}, createsIssues }: { live?: TrackLive | undefined; createsIssues: boolean },
): TrackRecorder {
  const keys: TrackedKeys = {}
  let failures = 0
  const consumeReplayed = (queue: RecordLine[]) => {
    for (
      let line = queue[0];
      line?.kind === 'tracked' || (line?.kind === 'crash' && line.step === TRACKING);
      line = queue[0]
    ) {
      queue.shift()
      if (line.kind === 'crash') {
        failures += 1
        throw new Error(line.error)
      }
      keys[line.ticket] = line.trackerKey
    }
  }
  return {
    async track(tickets: TicketRef[]) {
      consumeReplayed(replay.queue(FEATURE))
      const keyed = tickets.map((ticket) => ({ ...ticket, trackerKey: ticket.trackerKey ?? keys[ticket.id] }))
      const missing = keyed.filter((ticket) => ticket.trackerKey === undefined)
      const pastTracking = [...replay.queues.values()].some((lines) => lines.length > 0)
      if (replay.observing) {
        return createsIssues && missing.length > 0 && !pastTracking ? parked() : keys
      }
      if (pastTracking) {
        return keys
      }
      try {
        await live(missing, {
          tickets: keyed,
          recorded: keyed.filter((ticket) => keys[ticket.id] !== undefined).map((ticket) => ticket.id),
          created: async (ticket, trackerKey) => {
            keys[ticket] = trackerKey
            replay.progressed = true
            await replay.append(FEATURE, { kind: 'tracked', ticket, trackerKey })
          },
        })
      } catch (error) {
        failures += 1
        replay.progressed = true
        await replay.append(FEATURE, { kind: 'crash', step: TRACKING, attempt: failures, error: messageOf(error) })
        throw error
      }
      return keys
    },
  }
}
