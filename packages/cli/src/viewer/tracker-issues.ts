import type { FactoryConfig } from '@bernard/contracts/config'
import type { OpenIssues } from '@bernard/contracts/tracker'
import type { RecordReads } from '#cli/records/port.ts'
import { type CreateTracker, keysOfOtherFeatures } from '#cli/trackers/tracker.ts'

interface TrackerIssuesOptions {
  env: Record<string, string | undefined>
  createTracker: CreateTracker
  openRecords: () => Pick<RecordReads, 'all' | 'close'>
  warn: (line: string) => void
}

export function trackerIssues(
  tracker: FactoryConfig['adapters']['tracker'],
  { env, createTracker, openRecords, warn }: TrackerIssuesOptions,
): (() => Promise<OpenIssues>) | undefined {
  if (tracker === undefined) {
    return undefined
  }
  return async () => {
    try {
      const built = await createTracker(tracker, env)
      if (built === undefined) {
        throw new Error(`the ${tracker.type} tracker cannot be built`)
      }
      const { issues, partial } = await built.open()
      const records = openRecords()
      try {
        const tracked = await keysOfOtherFeatures(records, { warn })
        return { issues: issues.filter(({ key }) => !tracked.has(key)), partial }
      } finally {
        await records.close()
      }
    } catch (error) {
      warn(`the tracker's open issues cannot be listed: ${String(error)}`)
      throw new Error('the tracker is unavailable')
    }
  }
}
