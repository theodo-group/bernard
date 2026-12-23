import { ActorRef } from '@bernard/contracts/actor-ref'
import type { FactoryConfig } from '@bernard/contracts/config'
import type { BranchName, FeatureName } from '@bernard/contracts/ids'
import { UnparsableError } from '@bernard/contracts/json'
import { MAINTENANCE_PIPELINE } from '@bernard/contracts/pipeline/core-pipelines'
import { parsePast, type ReadLine } from '@bernard/orchestrator/record/layout'
import { lastPassedTicketsAttempt } from '@bernard/orchestrator/record/records'
import { messageOf } from '#cli/errors.ts'
import type { Forge, ReviewThread } from '#cli/forges/forge.ts'
import type { RecordReads } from '#cli/records/port.ts'
import type { Auditor } from './advisory.ts'
import { audit, type NotAudited } from './audit.ts'
import { type ChangedFile, changedFiles, type FilesToRead, filesToRead, matchesAny } from './changed-files.ts'
import { git } from './git.ts'
import { leftUnread, readHygiene } from './hygiene.ts'
import { type Vulnerabilities, vulnerabilitiesOf } from './vulnerabilities.ts'

const FIRST_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

export type MaintenanceScope = {
  since: string
  from: string
  counts: { vulnerabilities: number; reviewThreads: number; appFiles: number; testFiles: number }
  vulnerabilities: Vulnerabilities & { notAudited: NotAudited[] }
  reviewThreads: ReviewThread[]
  files: FilesToRead
}

export type SkippedRecord = { feature: FeatureName; reason: string }

export async function maintenanceScope({
  cwd,
  feature,
  base,
  records,
  forge,
  auditors,
  maintenance,
  protectedFiles,
  env,
  now = new Date(),
}: {
  cwd: string
  feature: FeatureName
  base: BranchName
  records: Pick<RecordReads, 'all' | 'readAttempt'>
  forge: Pick<Forge, 'unresolvedThreads'>
  auditors: readonly Auditor[]
  maintenance: FactoryConfig['maintenance']
  /** The globs no ticket may write. */
  protectedFiles: string[]
  env: Record<string, string | undefined>
  now?: Date
}): Promise<{ scope: MaintenanceScope; skipped: SkippedRecord[] }> {
  const { last, skipped } = await lastScan(records, feature)
  const since = last?.start ?? new Date(now.getTime() - FIRST_LOOKBACK_MS)
  const from = await commitBefore(cwd, since)
  const exclude = [...maintenance.exclude, ...protectedFiles]
  const tracked = (await git(cwd, 'ls-files', '-z')).split('\0')
  const threads = await forge.unresolvedThreads({ base, since })
  const reviewThreads = threads.filter(
    ({ path }) => path === undefined || (tracked.includes(path) && !matchesAny(path, protectedFiles)),
  )
  const { advisories, notAudited } = await audit({
    cwd,
    env,
    command: maintenance.audit,
    files: tracked.filter((path) => !matchesAny(path, exclude)),
    auditors,
  })
  const vulnerabilities = vulnerabilitiesOf(advisories)
  const files = filesToRead({
    changed: await changedFiles(cwd, from),
    unread: (last?.unread ?? []).filter(({ path }) => tracked.includes(path)),
    globs: { ...maintenance, exclude },
  })
  return {
    scope: {
      since: since.toISOString(),
      from,
      counts: {
        vulnerabilities: vulnerabilities.toFix.length,
        reviewThreads: reviewThreads.length,
        appFiles: files.app.length,
        testFiles: files.tests.length,
      },
      vulnerabilities: { ...vulnerabilities, notAudited },
      reviewThreads,
      files,
    },
    skipped,
  }
}

type Scan = { feature: FeatureName; start: Date; lines: ReadLine[] }

async function lastScan(
  records: Pick<RecordReads, 'all' | 'readAttempt'>,
  current: FeatureName,
): Promise<{ last: { start: Date; unread: ChangedFile[] } | undefined; skipped: SkippedRecord[] }> {
  const skipped: SkippedRecord[] = []
  // Warning: a record an older bernard wrote may not parse: it must not stop every later maintenance run.
  const skip = (feature: FeatureName, error: unknown) => {
    if (!(error instanceof UnparsableError)) {
      throw error
    }
    skipped.push({ feature, reason: messageOf(error).replace(/\s*\n\s*/g, ' ') })
  }
  const scans: Scan[] = []
  for (const { feature, record } of (await records.all()).filter((other) => other.feature !== current)) {
    try {
      scans.push(...scanOf(feature, parsePast(record, new ActorRef(feature))))
    } catch (error) {
      skip(feature, error)
    }
  }
  for (const scan of scans.toSorted((a, b) => b.start.getTime() - a.start.getTime())) {
    try {
      return { last: { start: scan.start, unread: await leftUnread(scan, records) }, skipped }
    } catch (error) {
      skip(scan.feature, error)
    }
  }
  return { last: undefined, skipped }
}

function scanOf(feature: FeatureName, { start, lines }: ReturnType<typeof parsePast>): Scan[] {
  return start.name === MAINTENANCE_PIPELINE &&
    start.at !== undefined &&
    lastPassedTicketsAttempt(lines) !== undefined &&
    readHygiene(lines)
    ? [{ feature, start: new Date(start.at), lines }]
    : []
}

async function commitBefore(cwd: string, date: Date): Promise<string> {
  const commit = await git(cwd, 'rev-list', '-1', '--first-parent', `--before=${date.toISOString()}`, 'HEAD')
  return commit === '' ? git(cwd, 'hash-object', '-t', 'tree', '/dev/null') : commit
}
