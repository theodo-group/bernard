import { OptimiseFileSchema, RUNS_TO_EXPIRE } from '@bernard/contracts/handoffs/optimise'
import type { FeatureName } from '@bernard/contracts/ids'
import { parseJson } from '@bernard/contracts/json'
import { featureFile } from '@bernard/orchestrator/record/layout'
import type { z } from 'zod'
import { causeKey, type Occurrence, stepOfKey, USAGE_KEY_PREFIX } from './causes.ts'
import { messageOf } from './errors.ts'

const ATTEMPTS_TO_RESOLVE = 3

export const OPTIMISE_FILE = 'optimise.json'

const FOLLOWED_ACTIONS = ['changed', 'unproven'] as const

type FollowedAction = (typeof FOLLOWED_ACTIONS)[number]

export interface Analysis {
  feature: FeatureName
  file: z.infer<typeof OptimiseFileSchema>
}

export interface Followed {
  key: string
  action: FollowedAction
  feature: FeatureName
  since?: string
  runsSince: number
}

export interface Run {
  feature: FeatureName
  firstAt?: string
  attempts: Record<string, number>
  occurrences: Occurrence[]
}

export interface FollowUp {
  key: string
  action: FollowedAction
  date: string
  attempts: number
  occurrences: number
  runsSince: number
  verdict: 'recurred' | 'expired' | 'resolved' | 'pending'
}

const isFollowed = (action: string): action is FollowedAction => FOLLOWED_ACTIONS.some((one) => one === action)

export async function analysisOf(
  repo: { featuresFolder: string; readOnBase(feature: FeatureName, file: string): Promise<string | undefined> },
  feature: FeatureName,
): Promise<Analysis | { skipped: string }> {
  const text = (await repo.readOnBase(feature, OPTIMISE_FILE)) ?? ''
  try {
    const file = parseJson(OptimiseFileSchema, {
      text,
      file: featureFile(repo.featuresFolder, { feature, file: OPTIMISE_FILE }),
    })
    return { feature, file }
  } catch (error) {
    return { skipped: `its ${OPTIMISE_FILE} does not match the schema: ${messageOf(error)}` }
  }
}

export function followedEntries(analyses: Analysis[]): Followed[] {
  const latest = new Map<string, { feature: FeatureName; analysedAt: number; action: string; since?: string }>()
  for (const { feature, file } of analyses) {
    const analysedAt = Date.parse(file.analysedAt)
    for (const cause of file.causes) {
      const known = latest.get(cause.key)
      if (known === undefined || analysedAt >= known.analysedAt) {
        latest.set(cause.key, {
          feature,
          analysedAt,
          action: cause.action,
          ...('since' in cause && { since: cause.since }),
        })
      }
    }
  }
  const runs = new Set(analyses.map(({ file }) => Date.parse(file.analysedAt)))
  return [...latest.entries()].flatMap(([key, { feature, analysedAt, action, since }]) =>
    isFollowed(action)
      ? [
          {
            key,
            action,
            feature,
            ...(since !== undefined && { since }),
            runsSince: [...runs].filter((run) => run > analysedAt).length,
          },
        ]
      : [],
  )
}

export function runAfter(run: Run, date: string): boolean {
  return run.firstAt !== undefined && Date.parse(run.firstAt) > Date.parse(date)
}

export function occurrencesAfter(key: string, { date, runs }: { date: string; runs: Run[] }): Occurrence[] {
  return runs
    .filter((run) => runAfter(run, date))
    .flatMap((run) => run.occurrences)
    .filter((occurrence) => causeKey(occurrence) === key)
}

export function followUp(followed: Followed, { date, runs }: { date: string; runs: Run[] }): FollowUp {
  const usage = followed.key.startsWith(USAGE_KEY_PREFIX)
  const step = stepOfKey(followed.key)
  const attempts = runs.filter((run) => runAfter(run, date)).reduce((sum, run) => sum + (run.attempts[step] ?? 0), 0)
  const occurrences = usage ? 0 : occurrencesAfter(followed.key, { date, runs }).length
  return {
    key: followed.key,
    action: followed.action,
    date,
    attempts,
    occurrences,
    runsSince: followed.runsSince,
    verdict: verdictOf({ usage, attempts, occurrences, runsSince: followed.runsSince }),
  }
}

function verdictOf({
  usage,
  attempts,
  occurrences,
  runsSince,
}: {
  usage: boolean
  attempts: number
  occurrences: number
  runsSince: number
}): FollowUp['verdict'] {
  if (occurrences > 0) {
    return 'recurred'
  }
  if ((usage || attempts < ATTEMPTS_TO_RESOLVE) && runsSince >= RUNS_TO_EXPIRE) {
    return 'expired'
  }
  if (!usage && attempts >= ATTEMPTS_TO_RESOLVE) {
    return 'resolved'
  }
  return 'pending'
}
