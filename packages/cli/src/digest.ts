import type { FeatureName } from '@bernard/contracts/ids'
import { outcomeOf, stepsHandingOff } from '@bernard/orchestrator/history/history'
import { attemptDir, type RecordLine, settledOutcome } from '@bernard/orchestrator/record/layout'
import type { StepProfile } from '@bernard/viewer/shared/project'
import { type Cause, causesOf, type Occurrence, reviewOccurrences } from './causes.ts'
import { messageOf } from './errors.ts'
import { type FailedAttempt, failureOccurrence } from './failed-attempt.ts'
import {
  type Analysis,
  analysisOf,
  type Followed,
  type FollowUp,
  followedEntries,
  followUp,
  OPTIMISE_FILE,
  occurrencesAfter,
  type Run,
  runAfter,
} from './follow-up.ts'
import { ownerOf, recordOccurrences } from './record-occurrences.ts'
import type { CreateRecordReads } from './records/port.ts'
import { openRecords } from './remote-records.ts'
import { findingsOf } from './review-handoff.ts'
import { profileSteps } from './step-profile.ts'

const OPTIMISE_PIPELINE = 'optimise'
const REVIEW_HANDOFF = 'code-review'

export type Digest = {
  features: FeatureName[]
  skipped: { feature: FeatureName; reason: string }[]
  causes: Cause[]
  followUps: FollowUp[]
  steps: StepProfile[]
  profiled: FeatureName[]
}

type Reading = Run & { records: RecordLine[][] }

type Repo = Awaited<ReturnType<typeof openRecords>>

export async function digest(options: {
  cwd: string
  createRecordReads: CreateRecordReads
  env: Record<string, string | undefined>
}): Promise<Digest> {
  const repo = await openRecords(options)
  try {
    return await digestOver(repo)
  } finally {
    await repo.close()
  }
}

async function digestOver(repo: Repo): Promise<Digest> {
  const features = (await repo.features()).toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const { analysed, analyses, skipped } = await analysesOf(repo, features)
  const followed = await Promise.all(
    followedEntries(analyses).map(async (entry) => ({ entry, date: await followedFrom(repo, entry) })),
  )
  const readings = await readingsOf(repo, {
    features,
    analysed,
    dates: followed.map(({ date }) => date),
    followed: followed.length > 0,
  })
  skipped.push(...readings.skipped)
  const live = readings.runs.filter(({ feature }) => !analysed.has(feature))
  const followUps = followed.map(({ entry, date }) => followUp(entry, { date, runs: readings.runs }))
  const analysedRuns = readings.runs.filter(({ feature }) => analysed.has(feature))
  const causes = causesOf([
    ...live.flatMap((run) => run.occurrences),
    ...followUps
      .filter(({ verdict }) => verdict === 'recurred')
      .flatMap(({ key, date }) => occurrencesAfter(key, { date, runs: analysedRuns })),
  ])
  await pointSamplesAtHandoffs(repo, causes)
  // Warning: a record written before the models were recorded would count as attempts without a model.
  const profiled = live.filter(({ records }) =>
    records.flat().some((line) => 'model' in line && line.model !== undefined),
  )
  return {
    features: live.map(({ feature }) => feature),
    skipped,
    causes,
    followUps,
    steps: profileSteps(profiled.flatMap((run) => run.records)),
    profiled: profiled.map(({ feature }) => feature),
  }
}

async function analysesOf(
  repo: Repo,
  features: FeatureName[],
): Promise<{ analysed: Set<FeatureName>; analyses: Analysis[]; skipped: Digest['skipped'] }> {
  const files = await Promise.all(
    features.map(async (feature) =>
      (await repo.holds(feature, OPTIMISE_FILE)) ? { feature, file: await analysisOf(repo, feature) } : undefined,
    ),
  )
  const held = files.filter((file) => file !== undefined)
  return {
    analysed: new Set(held.map(({ feature }) => feature)),
    analyses: held.flatMap(({ file }) => ('skipped' in file ? [] : [file])),
    skipped: held.flatMap(({ feature, file }) => ('skipped' in file ? [{ feature, reason: file.skipped }] : [])),
  }
}

async function followedFrom(repo: Repo, entry: Followed): Promise<string> {
  return new Date(entry.since ?? (await repo.addedAt(entry.feature, OPTIMISE_FILE))).toISOString()
}

async function readingsOf(
  repo: Repo,
  {
    features,
    analysed,
    dates,
    followed,
  }: { features: FeatureName[]; analysed: Set<FeatureName>; dates: string[]; followed: boolean },
): Promise<{ runs: Reading[]; skipped: Digest['skipped'] }> {
  const readings = await Promise.all(
    features
      .filter((feature) => !analysed.has(feature) || followed)
      .map(async (feature) => ({
        feature,
        reading: await readingOf(repo, { feature, analysed: analysed.has(feature), dates }),
      })),
  )
  return {
    runs: readings.flatMap(({ reading }) => (reading === undefined || 'skipped' in reading ? [] : [reading])),
    skipped: readings.flatMap(({ feature, reading }) =>
      reading !== undefined && 'skipped' in reading && !analysed.has(feature)
        ? [{ feature, reason: reading.skipped }]
        : [],
    ),
  }
}

async function readingOf(
  repo: Repo,
  { feature, analysed, dates }: { feature: FeatureName; analysed: boolean; dates: string[] },
): Promise<Reading | { skipped: string } | undefined> {
  try {
    const history = await repo.history(feature)
    if (history === undefined || history.start.name === OPTIMISE_PIPELINE) {
      return undefined
    }
    const { ended, exhausted, strays } = outcomeOf(history)
    const [stray] = Object.entries(strays)
    if (stray !== undefined) {
      const [ticket, steps] = stray
      return { skipped: `the record of ticket ${ticket} holds steps its pipeline does not: ${steps.join(', ')}` }
    }
    if (!ended) {
      return undefined
    }
    const { occurrences, failed } = recordOccurrences(feature, {
      featuresFolder: repo.featuresFolder,
      records: history,
      exhausted,
      reviewSteps: stepsHandingOff(history, REVIEW_HANDOFF),
    })
    const lines = [history.feature, ...Object.values(history.tickets)]
    const attempts: Record<string, number> = {}
    for (const line of lines.flat()) {
      const settled = settledOutcome(line)
      if (settled !== undefined) {
        attempts[settled.step] = (attempts[settled.step] ?? 0) + 1
      }
    }
    const run: Run = {
      feature,
      ...(history.start.at !== undefined && { firstAt: history.start.at }),
      attempts,
      occurrences: [],
    }
    const counted = !analysed || dates.some((date) => runAfter(run, date))
    const reviews = counted ? await Promise.all(failed.map((one) => reviewOf(repo, one))) : []
    return { ...run, occurrences: [...occurrences, ...reviews.flat()], records: lines }
  } catch (error) {
    return { skipped: messageOf(error) }
  }
}

async function pointSamplesAtHandoffs(repo: Repo, causes: Cause[]): Promise<void> {
  await Promise.all(
    causes
      .filter(({ kind }) => kind === 'crash' || kind === 'failure')
      .flatMap(({ step, samples = [] }) =>
        samples.map(async (sample) => {
          if (sample.attempt === undefined) {
            return
          }
          const at = { owner: ownerOf(sample.feature, sample.ticket), step, attempt: sample.attempt }
          if ((await repo.handoff(at)) !== '') {
            sample.record = `${attemptDir(repo.featuresFolder, at)}/handoff.json`
          }
        }),
      ),
  )
}

async function reviewOf(repo: Repo, failed: FailedAttempt): Promise<Occurrence[]> {
  const { owner, step, attempt } = failed
  const handoff = await repo.handoff({ owner, step, attempt })
  const record = `${attemptDir(repo.featuresFolder, { owner, step, attempt })}/handoff.json`
  const review = reviewOccurrences(
    { ...owner, step, attempt, ...(failed.at !== undefined && { at: failed.at }), record },
    findingsOf(handoff),
  )
  return review.length > 0 ? review : [failureOccurrence(failed)]
}
