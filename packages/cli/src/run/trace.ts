import { ActorRef } from '@bernard/contracts/actor-ref'
import { requestJson, type StepRequest } from '@bernard/orchestrator/step/step'
import type { RunWriter } from '@bernard/telemetry/telemetry'
import type { TraceEntry } from '@bernard/telemetry/trace'
import type { RunnerEvent } from '#cli/runners/runner.ts'

export function traceWriter(telemetry: RunWriter, say: (line: string) => void): (event: TraceEntry) => void {
  let traceBroken = false
  // A trace line that cannot be written is said once: the run goes on, it only shows less of itself.
  return (event: TraceEntry) => {
    try {
      telemetry.append({ kind: 'trace' }, JSON.stringify({ at: new Date().toISOString(), ...event }))
    } catch (error) {
      if (!traceBroken) {
        say(`the run's trace is not written: ${String(error)}`)
      }
      traceBroken = true
    }
  }
}

export function attemptKey({ step, attempt, ...owner }: StepRequest): string {
  return ActorRef.of(owner).traceKey(step, attempt)
}

export function serialize(event: RunnerEvent): TraceEntry {
  if (!('request' in event)) {
    return event
  }
  const { request, ...rest } = event
  return {
    ...rest,
    step: request.step,
    ticket: request.ticket,
    attempt: request.attempt,
    request: requestJson(request),
  }
}
