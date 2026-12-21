import type { RunSummary } from './summary.ts'

function linkedRuns(runs: RunSummary[], { runId, link }: { runId: string; link: 'resumes' | 'resumedBy' }): string[] {
  const byId = new Map(runs.map((run) => [run.id, run]))
  const found: string[] = []
  let next = byId.get(runId)?.[link]
  while (next !== undefined && next !== runId && !found.includes(next)) {
    found.push(next)
    next = byId.get(next)?.[link]
  }
  return found
}

export const earlierRuns = (runs: RunSummary[], runId: string) => linkedRuns(runs, { runId, link: 'resumes' }).reverse()

export const newestRun = (runs: RunSummary[], runId: string) =>
  linkedRuns(runs, { runId, link: 'resumedBy' }).at(-1) ?? runId
