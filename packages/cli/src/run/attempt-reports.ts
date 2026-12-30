import type { CrashListener } from '@bernard/orchestrator/ports'
import type { TraceEntry } from '@bernard/telemetry/trace'
import { ReportedCrash, type RunnerEvent } from '#cli/runners/runner.ts'
import { progressLine } from '#cli/session/progress.ts'
import { crashEvent } from './crash-event.ts'
import { attemptKey, serialize } from './trace.ts'

export function attemptReports({
  trace,
  say,
  handoffs,
}: {
  trace: (event: TraceEntry) => void
  say: (line: string) => void
  handoffs: boolean
}): { onEvent: (event: RunnerEvent) => void; onCrash: CrashListener } {
  const ended = new Set<string>()
  return {
    onEvent(event) {
      if (event.type === 'step.end') {
        ended.add(attemptKey(event.request))
      }
      trace(serialize(event))
      if (!('workId' in event)) {
        say(progressLine(event, handoffs))
      }
    },
    onCrash(request, error) {
      if (error instanceof ReportedCrash) {
        return
      }
      const event = crashEvent(request, { error, ended })
      trace(serialize(event))
      say(progressLine(event, false))
    },
  }
}
