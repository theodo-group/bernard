import type { FeatureName } from '@bernard/contracts/ids'
import { attemptDir, parseProgress } from '@bernard/orchestrator/record/layout'
import { lastPassedAttempt } from '@bernard/orchestrator/record/records'
import type { DependencyReport, StepRequest, StepRun } from '@bernard/orchestrator/step/step'
import type { RecordReads } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'

type Reads = Pick<RecordReads, 'read' | 'readAttempt'>

interface ReportCopy {
  dir: string
  content: string
}

/** The handoff of the last passed attempt of a dependency's report step, or why it cannot be read. */
async function reportOf(
  records: Reads,
  { features, feature, report }: { features: string; feature: FeatureName; report: DependencyReport },
): Promise<ReportCopy | { error: string }> {
  const owner = { feature, ticket: report.ticket }
  const record = await records.read(owner)
  const passed = lastPassedAttempt(record === undefined ? [] : parseProgress(record, owner), report.step)
  if (passed === undefined) {
    return { error: `ticket ${report.ticket} has no passed ${report.step} step in its record` }
  }
  const { attempt } = passed
  const dir = attemptDir(features, { owner, step: report.step, attempt })
  const content = await records.readAttempt(owner, { step: report.step, attempt })
  if (content === '') {
    return {
      error: `the handoff of ${report.step} attempt #${attempt} of ticket ${report.ticket} is not in the records (looked for ${dir}/handoff.json)`,
    }
  }
  return { dir, content }
}

/**
 * Gives each step of a ticket the report of every ticket it depends on that ended on a report: the handoff of the last
 * passed attempt of its report step, copied unchanged into the ticket's working copy before the step runs or is
 * rejoined, at that attempt's folder in the dependency's record, which each report's `handoffDir` names. A report
 * missing from the records blocks the step before it starts. A request without `reports` passes untouched.
 */
export function withDependencyReports(
  runner: Runner,
  { features, records }: { features: string; records: Reads },
): Runner {
  const known = new Map<string, ReportCopy>()
  const reportCopyOf = async (feature: FeatureName, report: DependencyReport) => {
    const key = `${feature}/${report.ticket}/${report.step}`
    try {
      const copy = await reportOf(records, { features, feature, report })
      if (!('error' in copy)) {
        known.set(key, copy)
      }
      return copy
    } catch (error) {
      const earlier = known.get(key)
      if (earlier === undefined) {
        throw error
      }
      return earlier
    }
  }
  const reported =
    (go: Runner['run']): Runner['run'] =>
    async (request: StepRequest, options): Promise<StepRun> => {
      if (request.reports === undefined) {
        return go(request, options)
      }
      const copies: (DependencyReport & ReportCopy)[] = []
      for (const report of request.reports) {
        const found = await reportCopyOf(request.feature, report)
        if ('error' in found) {
          const error = `ticket ${request.ticket} of ${request.feature} cannot start: ${found.error}`
          return { outcome: { result: 'blocked', decisions: [], error } }
        }
        copies.push({ ...report, ...found })
      }
      for (const { dir, content } of copies) {
        await runner.placeFile(request, { path: `${dir}/handoff.json`, content })
      }
      const reports = copies.map(({ ticket, step, dir }) => ({ ticket, step, handoffDir: dir }))
      return go({ ...request, reports }, options)
    }
  return { ...runner, run: reported(runner.run), rejoin: reported(runner.rejoin) }
}
