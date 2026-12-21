import type { RunActivity } from '#telemetry/telemetry.ts'
import type { TraceSummary } from './run-list.ts'

export function linkResumes(
  traces: { activity: RunActivity; trace: TraceSummary }[],
  prepares: (entry: { activity: RunActivity; trace: TraceSummary }) => boolean,
): {
  resumes: Map<string, string>
  resumedBy: Map<string, string>
} {
  const resumes = new Map<string, string>()
  const resumedBy = new Map<string, string>()
  const runs = traces
    .filter((entry) => entry.trace.pipelineName !== undefined || prepares(entry))
    .map(({ activity }) => activity)
  const started = (run: RunActivity) => Date.parse(run.startedAt)
  for (const run of runs) {
    if (run.command !== 'resume') {
      continue
    }
    const previous = runs
      .filter(
        (other) =>
          other.feature === run.feature &&
          (other.command === 'run' || other.command === 'resume') &&
          started(other) < started(run),
      )
      .sort((a, b) => started(a) - started(b))
      .at(-1)
    if (previous === undefined) {
      continue
    }
    resumes.set(run.run, previous.run)
    resumedBy.set(previous.run, run.run)
  }
  return { resumes, resumedBy }
}
