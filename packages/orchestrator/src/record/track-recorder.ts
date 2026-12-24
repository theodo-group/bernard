import { StepId } from '@bernard/contracts/ids'
import { messageOf } from '#orchestrator/error-message.ts'
import type { TrackedKeys, TrackLive, TrackRecorder } from '#orchestrator/ports.ts'
import type { TicketRef } from '#orchestrator/ticket/ticket-ref.ts'
import type { ActorRecord } from './actor-record.ts'
import { parked } from './parked.ts'
import type { RunProgress } from './run-progress.ts'

const TRACKING = StepId.parse('tracking')

export interface TrackOptions {
  live?: TrackLive | undefined
  createsIssues: boolean
  replaying: () => boolean
}

export function trackRecorder(
  record: ActorRecord,
  { live = async () => {}, createsIssues, replaying, progress }: TrackOptions & { progress: RunProgress },
): TrackRecorder {
  const keys: TrackedKeys = {}
  let failures = 0
  const consumeReplayed = () => {
    for (
      let line = record.next;
      line?.kind === 'tracked' || (line?.kind === 'crash' && line.step === TRACKING);
      line = record.next
    ) {
      record.take(line)
      if (line.kind === 'crash') {
        failures += 1
        throw new Error(line.error)
      }
      keys[line.ticket] = line.trackerKey
    }
  }
  return {
    async track(tickets: TicketRef[]) {
      consumeReplayed()
      const keyed = tickets.map((ticket) => ({ ...ticket, trackerKey: ticket.trackerKey ?? keys[ticket.id] }))
      const missing = keyed.filter((ticket) => ticket.trackerKey === undefined)
      const pastTracking = replaying()
      if (progress.observing) {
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
            progress.advance()
            await record.append({ kind: 'tracked', ticket, trackerKey })
          },
        })
      } catch (error) {
        failures += 1
        progress.advance()
        await record.append({ kind: 'crash', step: TRACKING, attempt: failures, error: messageOf(error) })
        throw error
      }
      return keys
    },
  }
}
