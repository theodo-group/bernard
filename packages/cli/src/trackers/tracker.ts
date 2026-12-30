import { ActorId } from '@bernard/contracts/actor-id'
import type { FactoryConfig } from '@bernard/contracts/config'
import { FeatureName } from '@bernard/contracts/ids'
import type { Tracker } from '@bernard/contracts/tracker'
import { parsePast } from '@bernard/orchestrator/record/layout'
import { trackerKeysOf } from '@bernard/orchestrator/record/records'
import type { StepOutcome, StepRequest } from '@bernard/orchestrator/step/step'
import { ConfigError } from '#cli/config.ts'
import type { RecordsPort } from '#cli/records/port.ts'
import type { Runner } from '#cli/runners/runner.ts'

type TrackerConfig = FactoryConfig['adapters']['tracker']

/** Reports a problem the run goes on through. */
type Warn = (line: string) => void

/** Builds the tracker adapter the project's config names: the entry point wires it, so the port imports no adapter. */
export type CreateTracker = (
  config: TrackerConfig,
  env: Record<string, string | undefined>,
) => Promise<Tracker | undefined>

/** The feature a tracker key names is the one the adapter names after the key, such as `data-12` for `DATA-12`. */
export function featureId(feature: string, tracker: Tracker | undefined): FeatureName {
  const key = tracker?.keyOf(feature)
  return FeatureName.parse(tracker === undefined || key === undefined ? feature : tracker.featureOf(key))
}

/**
 * Resolves what a feature starts from: a tracker key names the feature after the issue, which gives it its input, its
 * summary as a title over its description. Any other value is the feature's id. An issue outside the
 * tracker's project, or one that cannot be read, is a config error, as a wrong status is: the run would move an issue
 * of another team's project.
 */
export async function resolveFeature(
  given: string,
  tracker: Tracker | undefined,
): Promise<{ feature: FeatureName; trackerKey?: string; input?: string }> {
  const feature = featureId(given, tracker)
  const key = tracker?.keyOf(given)
  if (tracker === undefined || key === undefined) {
    return { feature }
  }
  const unreadable = (error: unknown) => {
    throw new ConfigError(`the tracker issue ${given} cannot be read: ${String(error)}`)
  }
  if (!(await tracker.exists(key).catch(unreadable))) {
    throw new ConfigError(`the tracker issue ${given} is not an issue of the tracker's project`)
  }
  const issue = await tracker.read(key).catch(unreadable)
  return { feature, trackerKey: key, input: `# ${issue.title}\n\n${issue.markdown}`.trim() }
}

export function titleOfInput(input: string): string | undefined {
  const title = (input.split('\n')[0] ?? '').replace(/^#+/, '').trim()
  return title === '' ? undefined : title
}

/**
 * Refuses to start a feature from an issue another feature already tracks, as its own or a ticket's: both features
 * would move it, each on its own events.
 */
export async function refuseTrackedKey(
  records: Pick<RecordsPort, 'all'>,
  { feature, trackerKey, warn }: { feature: FeatureName; trackerKey: string; warn: Warn },
): Promise<void> {
  const holder = (await keysOfOtherFeatures(records, { feature, warn })).get(trackerKey)
  if (holder !== undefined) {
    throw new ConfigError(`the tracker issue ${trackerKey} is already tracked by feature ${holder}`)
  }
}

/**
 * Checks the tracker keys a passed `tickets` step returns, inside the recorded run, so that the record holds the
 * failure and a resume replays it (IDR records-and-resume). A key the tracker does not know, one two tickets share, the feature's
 * own, one another feature tracks, or any key without a tracker fails the step: each would leave an issue that
 * never moves, or one two features move.
 */
export function withTrackerKeys(
  runner: Runner,
  { tracker, records, warn }: { tracker: Tracker | undefined; records: Pick<RecordsPort, 'all'>; warn: Warn },
): Runner {
  const checked =
    (run: Runner['run']): Runner['run'] =>
    async (request, options) => {
      const ran = await run(request, options)
      const { outcome } = ran
      if (request.ref.step !== 'tickets' || outcome.result !== 'passed') {
        return ran
      }
      const canonical = canonicalKeys(outcome, tracker)
      const problems = await keyProblems({ request, outcome: canonical, tracker, records, warn })
      if (problems.length === 0) {
        return { ...ran, outcome: canonical }
      }
      return {
        ...ran,
        outcome: { ...outcome, result: 'failed', failureClass: 'unknown-tracker-key', error: problems.join('\n') },
      }
    }
  return { ...runner, run: checked(runner.run), rejoin: checked(runner.rejoin) }
}

function canonicalKeys(outcome: StepOutcome, tracker: Tracker | undefined): StepOutcome {
  if (tracker === undefined || outcome.tickets === undefined) {
    return outcome
  }
  const tickets = outcome.tickets.map((ticket) => {
    const key = ticket.trackerKey === undefined ? undefined : tracker.keyOf(ticket.trackerKey)
    return key === undefined ? ticket : { ...ticket, trackerKey: key }
  })
  return { ...outcome, tickets }
}

async function isIssue(tracker: Tracker, key: string): Promise<boolean> {
  return tracker.keyOf(key) !== undefined && (await tracker.exists(key))
}

async function keyProblems({
  request,
  outcome,
  tracker,
  records,
  warn,
}: {
  request: StepRequest
  outcome: StepOutcome
  tracker: Tracker | undefined
  records: Pick<RecordsPort, 'all'>
  warn: Warn
}) {
  const keyed = (outcome.tickets ?? []).flatMap((ticket) =>
    ticket.trackerKey === undefined
      ? []
      : [{ actorId: ActorId.forTicket(request.ref.actorId.feature, ticket.id), key: ticket.trackerKey }],
  )
  if (keyed.length === 0) {
    return []
  }
  const trackedBy =
    tracker === undefined
      ? new Map<string, string>()
      : await keysOfOtherFeatures(records, { feature: request.ref.actorId.feature, warn })
  const problems: string[] = []
  for (const { actorId, key } of keyed) {
    const of = `${actorId.label}'s tracker key ${key}`
    const holder = trackedBy.get(key)
    if (tracker === undefined) {
      problems.push(`${of}: the project sets no \`adapters.tracker\``)
    } else if (key === request.trackerKey) {
      problems.push(`${of} is the feature's own issue`)
    } else if (keyed.some((other) => other.key === key && other.actorId.ticket !== actorId.ticket)) {
      problems.push(`${of} is shared with another ticket`)
    } else if (holder !== undefined) {
      problems.push(`${of} is already tracked by feature ${holder}`)
    } else if (!(await isIssue(tracker, key))) {
      problems.push(`${of} is not an issue of the tracker's project`)
    }
  }
  return problems
}

/**
 * Each tracker key the record of a feature other than `feature` holds, its own or a ticket's, and that feature. A
 * record that cannot be read is skipped with a warning naming its feature: it does not decide for every other one.
 * Without `feature`, the keys of every feature.
 */
export async function keysOfOtherFeatures(
  records: Pick<RecordsPort, 'all'>,
  { feature, warn }: { feature?: FeatureName; warn: Warn },
) {
  const trackedBy = new Map<string, string>()
  for (const { feature: other, record } of await records.all()) {
    if (other === feature) {
      continue
    }
    let keys: string[]
    try {
      keys = trackerKeysOf(parsePast(record, new ActorId(other)))
    } catch (error) {
      warn(`the tracker keys of feature ${other} are not checked: its record cannot be read: ${String(error)}`)
      continue
    }
    for (const key of keys) {
      trackedBy.set(key, other)
    }
  }
  return trackedBy
}
