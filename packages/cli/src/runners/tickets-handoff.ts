import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FeatureName } from '@bernard/contracts/ids'
import { attemptDir, parsePast } from '@bernard/orchestrator/record/layout'
import { lastPassedTicketsAttempt } from '@bernard/orchestrator/record/records'
import type { StepRequest, StepRun } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from './runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

/** Where a ticket's working copy holds the copy of the `tickets` attempt's handoff: that attempt's folder in the feature's record. */
function ticketsHandoffDir(features: string, { feature, attempt }: { feature: FeatureName; attempt: number }) {
  return attemptDir(features, { owner: { feature }, step: 'tickets', attempt })
}

/** The handoff of the `tickets` attempt that created the ticket, or why it cannot be read. */
async function ticketsHandoffOf(
  records: Reads,
  { features, request }: { features: string; request: StepRequest },
): Promise<{ dir: string; content: string } | { error: string }> {
  const { feature } = request
  const cannotStart = `${ActorRef.of(request).label} of ${feature} cannot start`
  const record = await records.read({ feature })
  const passed = lastPassedTicketsAttempt(record === undefined ? [] : parsePast(record, { feature }).lines)
  if (passed === undefined) {
    return { error: `${cannotStart}: the record of ${feature} holds no passed tickets step` }
  }
  const { attempt } = passed
  const dir = ticketsHandoffDir(features, { feature, attempt })
  const content = await records.readAttempt({ feature }, { step: 'tickets', attempt })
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
  const handoffOf = async (request: StepRequest) => {
    try {
      const handoff = await ticketsHandoffOf(records, { features, request })
      if (!('error' in handoff)) {
        known.set(request.feature, handoff)
      }
      return handoff
    } catch (error) {
      const earlier = known.get(request.feature)
      if (earlier === undefined) {
        throw error
      }
      return earlier
    }
  }
  const handedOff =
    (go: Runner['run']): Runner['run'] =>
    async (request, options): Promise<StepRun> => {
      if (request.ticket === undefined) {
        return go(request, options)
      }
      const handoff = await handoffOf(request)
      if ('error' in handoff) {
        return { outcome: { result: 'blocked', decisions: [], error: handoff.error } }
      }
      await runner.placeFile(request, { path: `${handoff.dir}/handoff.json`, content: handoff.content })
      return go({ ...request, ticketsHandoffDir: handoff.dir }, options)
    }
  return { ...runner, run: handedOff(runner.run), rejoin: handedOff(runner.rejoin) }
}
