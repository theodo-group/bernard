import { join } from 'node:path'
import type { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { FeatureName } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { type RecordLine, recordLog } from '@bernard/orchestrator/record/layout'
import { startFeature } from '@bernard/orchestrator/record/record'
import type { StepRequest, StepRun } from '@bernard/orchestrator/step/step'
import { aLinearUpstream } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { tempFolder } from '@bernard/testing/temp-folder'
import { waitFor } from 'xstate'
import { commitRecordsOnRemote } from '#cli-test/helpers/records/records-on-remote.ts'
import { initRepo, type Overlay, overlayFiles, pushToNewRemote } from './git-project.ts'

const CONFIG = `export default {
  harness: 'claude-code',
  project: { name: 'Status' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'any', repo: 'any' } },
}
`

/** The config of a project whose `bugfix` pipeline goes into `develop`, and whose `feature` pipeline into `main`. */
export const TWO_BASES: Overlay = {
  config: CONFIG.replace('\n}\n', "\n  defaultPipeline: 'feature',\n}\n"),
  pipelines: "export default { pipelines: { feature: {}, bugfix: { baseBranch: 'develop' } } }\n",
}

const pipeline = PipelineSchema.parse({
  upstream: aLinearUpstream('plan'),
  delivery: {
    graphs: {
      ticket: {
        steps: {
          implement: { prompt: 'implement', onPass: 'validate' },
          validate: { prompt: 'validate', onPass: 'report' },
          report: { prompt: 'report', onPass: 'DONE' },
        },
      },
    },
  },
})

/** Runs the feature until ticket 02's implement hangs, and gives each record's log, its lines dated. */
async function recordsOf(feature: FeatureName, at: string): Promise<Map<string, string>> {
  const logs = new Map<string, string>()
  await recordFeature(feature, async (actorId, line) => {
    const path = recordLog('docs/features', actorId)
    logs.set(path, `${logs.get(path) ?? ''}${JSON.stringify({ at, ...line })}\n`)
  })
  return logs
}

export async function recordFeature(
  feature: FeatureName,
  append: (actorId: ActorId, line: RecordLine) => Promise<void>,
): Promise<void> {
  const run = await startFeature({
    name: 'default',
    feature,
    naming: DEFAULT_BRANCH_NAMING,
    pipeline,
    append,
    runner: {
      run: (request: StepRequest): Promise<StepRun> => {
        if (request.ref.actorId.ticket === '02') {
          return new Promise(() => {})
        }
        const tickets = [
          { id: id.FIRST_TICKET, dependsOn: [] },
          { id: id.SECOND_TICKET, dependsOn: [id.FIRST_TICKET] },
        ]
        return Promise.resolve({
          outcome: { result: 'passed', decisions: [], ...(request.ref.step === 'tickets' && { tickets }) },
        })
      },
    },
  })
  run.machine.start()
  await waitFor(run.machine, (s) => s.context.done.includes(id.FIRST_TICKET), { timeout: 2000 })
  await run.settled()
  run.machine.stop()
}

/** A project and its remote, with each feature's records on the records branch. */
export async function project(
  features: Record<string, string>,
  overlay: Overlay = { config: CONFIG },
): Promise<string> {
  const root = tempFolder('bernard-status-')
  const cwd = join(root, 'project')
  initRepo(cwd, overlayFiles(overlay))
  pushToNewRemote(cwd, join(root, 'origin.git'))
  for (const [feature, at] of Object.entries(features)) {
    commitRecordsOnRemote(cwd, {
      files: Object.fromEntries(await recordsOf(FeatureName.parse(feature), at)),
      message: `records of ${feature}`,
    })
  }
  return cwd
}
