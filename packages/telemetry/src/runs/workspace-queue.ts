import type { FeatureName } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import type { WorkspaceQueue } from '@bernard/orchestrator/status/status'
import type { Telemetry } from '#telemetry/telemetry.ts'
import { actorsOf } from './actors.ts'

export async function workspaceQueueOf(
  telemetry: Telemetry,
  { feature, pid }: { feature: FeatureName; pid: number },
): Promise<WorkspaceQueue> {
  const run = (await telemetry.runs()).find((activity) => activity.feature === feature && activity.pid === pid)
  if (run === undefined) {
    return new Map()
  }
  const lines = (await telemetry.read(run.run, { kind: 'trace' })) ?? []
  const actors = actorsOf(lines.flatMap((line) => parseTraceLine(line) ?? []))
  return new Map(actors.flatMap(({ actor, view }) => (view?.state === 'queued' ? [[actor, view.place] as const] : [])))
}
