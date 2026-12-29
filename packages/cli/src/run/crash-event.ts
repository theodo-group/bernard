import type { StepRequest } from '@bernard/orchestrator/step/step'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { attemptKey } from './trace.ts'

export function crashEvent(
  request: StepRequest,
  { error, ended }: { error: Error; ended: ReadonlySet<string> },
): Extract<RunnerEvent, { type: 'warning' | 'step.end' }> {
  return ended.has(attemptKey(request))
    ? {
        type: 'warning',
        message: `${request.ticket === undefined ? 'feature' : `ticket ${request.ticket}`}: ${request.step} #${request.attempt} crashed after its runner reported it: ${error.message}`,
      }
    : { type: 'step.end', request, error: error.message }
}
