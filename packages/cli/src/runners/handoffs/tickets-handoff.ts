import type { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { TICKETS_STEP } from '@bernard/contracts/step/step'
import { attemptDir, parsePast } from '@bernard/orchestrator/record/layout'
import { lastPassedTicketsAttempt } from '@bernard/orchestrator/record/records'
import type { StepRun } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import { workingCopyOf } from '#cli/runners/git/working-copy-ref.ts'
import type { Runner } from '#cli/runners/runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

/** The handoff of the `tickets` attempt that created the ticket, or why it cannot be read. */
async function ticketsHandoffOf(
  records: Reads,
  { features, actorId }: { features: string; actorId: ActorId },
): Promise<{ dir: string; content: string } | { error: string }> {
  const { feature, featureActorId } = actorId
  const cannotStart = `${actorId.label} cannot start`
  const record = await records.read(featureActorId)
  const passed = lastPassedTicketsAttempt(record === undefined ? [] : parsePast(record, featureActorId).lines)
  if (passed === undefined) {
    return { error: `${cannotStart}: the record of ${feature} holds no passed tickets step` }
  }
  const { attempt } = passed
  const ref = new AttemptRef(featureActorId, { step: TICKETS_STEP, attempt })
  // Where a ticket's working copy holds the copy of the `tickets` attempt's handoff: that attempt's folder in the
  // feature's record.
  const dir = attemptDir(features, ref)
  const content = await records.readAttempt(ref)
  if (content === '') {
    return {
      error: `${cannotStart}: the handoff of its tickets attempt #${attempt} is not in the records (looked for ${dir}/handoff.json)`,
    }
  }
  return { dir, content }
}

/**
 * Gives each step of a ticket the handoff of the `tickets` attempt that created the ticket: copied unchanged into the
 * ticket's working copy before the step runs or is rejoined, its folder in `attemptDir`. A handoff missing from
 * the records blocks the step before it starts. A feature's own steps pass untouched.
 */
export function withTicketsHandoff(
  runner: Runner,
  { features, records }: { features: string; records: Reads },
): Runner {
  const known = new Map<string, { dir: string; content: string }>()
  const handoffOf = async (actorId: ActorId) => {
    try {
      const handoff = await ticketsHandoffOf(records, { features, actorId })
      if (!('error' in handoff)) {
        known.set(actorId.feature, handoff)
      }
      return handoff
    } catch (error) {
      const earlier = known.get(actorId.feature)
      if (earlier === undefined) {
        throw error
      }
      return earlier
    }
  }
  const handedOff =
    (go: Runner['run']): Runner['run'] =>
    async (request, options): Promise<StepRun> => {
      if (request.ref.actorId.ticket === undefined) {
        return go(request, options)
      }
      const handoff = await handoffOf(request.ref.actorId)
      if ('error' in handoff) {
        return { outcome: { result: 'blocked', decisions: [], error: handoff.error } }
      }
      await runner.placeFile(workingCopyOf(request), { path: `${handoff.dir}/handoff.json`, content: handoff.content })
      return go({ ...request, ticketsHandoffDir: handoff.dir }, options)
    }
  return { ...runner, run: handedOff(runner.run), rejoin: handedOff(runner.rejoin) }
}
