import { execFile } from 'node:child_process'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { baseBranchesOf } from '@bernard/contracts/config'
import type { BranchNaming } from '@bernard/contracts/config/branch-naming'
import { type FeatureName, TicketId } from '@bernard/contracts/ids'
import { namingOf } from '@bernard/orchestrator/feature/branch'
import { readHistory } from '@bernard/orchestrator/history/history'
import { featureFile, type ReadLine, type RecordOwner } from '@bernard/orchestrator/record/layout'
import { observeFeature } from '@bernard/orchestrator/record/observe'
import { RecordDivergence } from '@bernard/orchestrator/record/record'
import type { ReadRecords, Records } from '@bernard/orchestrator/record/records'
import type { FeatureView } from '@bernard/orchestrator/status/status'
import { resumeCommand } from '#cli/answers/resume-command.ts'
import { loadConfig } from '#cli/config.ts'
import { messageOf } from '#cli/errors.ts'
import { holderOf, lockOf } from '#cli/processes/lock.ts'
import type { CreateRecordReads, RecordCopy, RecordReads } from './port.ts'
import { NoRecordError, ReplayError, readReplayable } from './records.ts'

const REMOTE = 'origin'

export async function observed(
  feature: FeatureName,
  { records, copyOf, naming }: { records: Records; copyOf: RecordReads['copyOf']; naming: BranchNaming },
): Promise<FeatureView> {
  try {
    return await observeFeature({ feature, naming, records })
  } catch (error) {
    const fix =
      error instanceof RecordDivergence
        ? `. ${fixOf(feature, { divergence: error, copy: await copyOf(ownerOf(feature, error.record)) })}`
        : ''
    throw new ReplayError(`the records of feature ${feature} do not replay: ${messageOf(error)}${fix}`)
  }
}

function ownerOf(feature: FeatureName, record: string): RecordOwner {
  return record === 'feature' ? { feature } : { feature, ticket: TicketId.parse(record) }
}

function placeOf({ path, in: place }: RecordCopy): { where: string; save: string } {
  return 'ref' in place
    ? { where: ` of ${path} on ${place.ref}`, save: 'push, ' }
    : {
        where: ` of ${path} in ${place.clone}`,
        save: place.pushes ? 'commit, rebase on the remote and push, ' : 'commit, ',
      }
}

function fixOf(
  feature: FeatureName,
  { divergence, copy }: { divergence: RecordDivergence; copy: RecordCopy | undefined },
): string {
  const { where, save } = copy === undefined ? { where: '', save: '' } : placeOf(copy)
  const edit = divergence.remove
    ? `Remove line ${divergence.line}${where}`
    : `Make line ${divergence.line}${where} follow the pipeline, or remove it`
  return `${edit}, ${save}then \`${resumeCommand({ feature, ticket: undefined, flags: [] })}\` carries the run on`
}

interface FeatureRecords {
  feature: FeatureName
  records: Records
  copyOf: RecordReads['copyOf']
  lastActivity: Date
}

/**
 * The records through the project's records adapter (IDR records-and-resume): every feature's log and every ticket's, whatever
 * the state of the code's branches. The base branches are read for one file only, a feature's `optimise.json`.
 */
export async function openRecords({
  cwd,
  createRecordReads,
  env,
}: {
  cwd: string
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}) {
  const root = resolve(cwd)
  const config = await loadConfig(join(root, '.factory'))
  const features = config.paths.features
  const git = async (...args: string[]) =>
    (await promisify(execFile)('git', ['-C', root, ...args], { windowsHide: true })).stdout
  let bases: Promise<string[]> | undefined
  const fetchBases = async () => {
    const refs: string[] = []
    for (const name of baseBranchesOf(config)) {
      const ref = `${REMOTE}/${name}`
      try {
        await git('fetch', '-q', REMOTE, `+refs/heads/${name}:refs/remotes/${ref}`)
        refs.push(ref)
      } catch {}
    }
    return refs
  }
  const baseRefs = () => (bases ??= fetchBases())
  const reads = createRecordReads(config.adapters.records, { root, scratch: config.paths.scratch, features, env })

  return {
    featuresFolder: features,

    naming: namingOf(config),

    close: reads.close,

    driver: (feature: FeatureName) => holderOf(lockOf({ root, scratch: config.paths.scratch }, feature)),

    async holds(feature: FeatureName, file: string): Promise<boolean> {
      for (const ref of await baseRefs()) {
        try {
          await git('cat-file', '-e', `${ref}:${featureFile(features, { feature, file })}`)
          return true
        } catch {}
      }
      return false
    },

    async readOnBase(feature: FeatureName, file: string): Promise<string | undefined> {
      for (const ref of await baseRefs()) {
        try {
          return await git('show', `${ref}:${featureFile(features, { feature, file })}`)
        } catch {}
      }
      return undefined
    },

    async changedAt(feature: FeatureName, file: string): Promise<string> {
      const path = featureFile(features, { feature, file })
      const dates: string[] = []
      for (const ref of await baseRefs()) {
        const changed = await git('log', '--first-parent', '--diff-filter=AM', '--format=%cI', ref, '--', path)
        dates.push(...changed.split('\n').filter((date) => date !== ''))
      }
      const last = dates
        .map((date) => new Date(date).toISOString())
        .toSorted()
        .at(-1)
      if (last === undefined) {
        throw new Error(`no commit of the base branches adds or modifies ${path}`)
      }
      return last
    },

    handoff: ({ owner, step, attempt }: { owner: RecordOwner; step: string; attempt: number }): Promise<string> =>
      reads.readAttempt(owner, { step, attempt }),

    features: reads.features,

    history: (feature: FeatureName) => readHistory(feature, reads.read),

    async read(feature: FeatureName): Promise<FeatureRecords> {
      const records = await readReplayable(feature, async (owner) => (await reads.read(owner)) ?? '')
      if (records === undefined) {
        const place = (await reads.copyOf({ feature }))?.in
        throw new NoRecordError(
          `feature ${feature} has no record${place !== undefined && 'ref' in place ? ` on ${place.ref}` : ''}`,
        )
      }
      return { feature, records, copyOf: reads.copyOf, lastActivity: lastActivityOf(records) }
    },
  }
}

/** When the records' last line was written: each line carries its `at`. The epoch when none does. */
export function lastActivityOf({ feature, tickets }: ReadRecords): Date {
  const last = (lines: ReadLine[]) => lines.at(-1)?.at
  const dates = [last(feature), ...Object.values(tickets).map(last)].flatMap((at) => at ?? [])
  return new Date(Math.max(0, ...dates.map((at) => Date.parse(at))))
}
