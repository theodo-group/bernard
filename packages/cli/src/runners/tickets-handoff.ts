import type { ActorRef } from '@bernard/contracts/actor-ref'
import { attemptDir, parsePast } from '@bernard/orchestrator/record/layout'
import { lastPassedTicketsAttempt } from '@bernard/orchestrator/record/records'
import type { StepRun } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from './runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

/** Where a ticket's working copy holds the copy of the `tickets` attempt's handoff: that attempt's folder in the feature's record. */
function ticketsHandoffDir(features: string, { ref, attempt }: { ref: ActorRef; attempt: number }) {
  return attemptDir(features, { ref, step: 'tickets', attempt })
}

/** The handoff of the `tickets` attempt that created the ticket, or why it cannot be read. */
async function ticketsHandoffOf(
  records: Reads,
  { features, ref }: { features: string; ref: ActorRef },
): Promise<{ dir: string; content: string } | { error: string }> {
  const { feature, featureRef } = ref
  const cannotStart = `${ref.label} cannot start`
  const record = await records.read(featureRef)
  const passed = lastPassedTicketsAttempt(record === undefined ? [] : parsePast(record, featureRef).lines)
  if (passed === undefined) {
    return { error: `${cannotStart}: the record of ${feature} holds no passed tickets step` }
  }
  const { attempt } = passed
  const dir = ticketsHandoffDir(features, { ref: featureRef, attempt })
  const content = await records.readAttempt(featureRef, { step: 'tickets', attempt })
  if (content === '') {
    return {
      error: `${cannotStart}: the handoff of its tickets attempt #${attempt} is not in the records (looked for ${dir}/handoff.json)`,
    }
  }
  return { dir, content }
}

/**
 * Gives each step of a ticket the handoff of the `tickets` attempt that created the ticket: copied unchanged into the
 * ticket's working copy before the step runs or is rejoined, its folder in `ticketsHandoffDir`. A handoff missing from
 * the records blocks the step before it starts. A feature's own steps pass untouched.
 */
export function withTicketsHandoff(
  runner: Runner,
  { features, records }: { features: string; records: Reads },
): Runner {
  const known = new Map<string, { dir: string; content: string }>()
  const handoffOf = async (ref: ActorRef) => {
    try {
      const handoff = await ticketsHandoffOf(records, { features, ref })
      if (!('error' in handoff)) {
        known.set(ref.feature, handoff)
      }
      return handoff
    } catch (error) {
      const earlier = known.get(ref.feature)
      if (earlier === undefined) {
        throw error
      }
      return earlier
    }
  }
  const handedOff =
    (go: Runner['run']): Runner['run'] =>
    async (request, options): Promise<StepRun> => {
      if (request.ref.ticket === undefined) {
        return go(request, options)
      }
      const handoff = await handoffOf(request.ref)
      if ('error' in handoff) {
        return { outcome: { result: 'blocked', decisions: [], error: handoff.error } }
      }
      await runner.placeFile(request, { path: `${handoff.dir}/handoff.json`, content: handoff.content })
      return go({ ...request, ticketsHandoffDir: handoff.dir }, options)
    }
  return { ...runner, run: handedOff(runner.run), rejoin: handedOff(runner.rejoin) }
}
