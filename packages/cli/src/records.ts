import type { BranchName, FeatureName } from '@bernard/contracts/ids'
import { UnparsableError } from '@bernard/contracts/json'
import { type History, outcomeOf, readHistory } from '@bernard/orchestrator/history/history'
import { parsePast, type RecordOwner } from '@bernard/orchestrator/record/layout'
import { type Records, readRecords, ticketsOf } from '@bernard/orchestrator/records'
import type { RecordsPort } from './records/port.ts'
import type { Runner } from './runners/runner.ts'

/** A feature's records forbid what was asked: run one that has a record, or resume one that has none. */
export class RecordError extends Error {}

export class NoRecordError extends RecordError {}

export class ReplayError extends Error {}

/** The feature's records read, but the pipeline they started with is one this Bernard cannot run. */
export class PastRecordError extends RecordError {
  readonly history: History

  constructor(feature: FeatureName, history: History) {
    const version = history.start.factory?.version
    const by = version === undefined ? 'another version of Bernard' : `Bernard ${version}`
    const again = `start it again from scratch with \`bernard run ${feature} --fresh\``
    super(
      outcomeOf(history).ended
        ? `feature ${feature} is done, run by ${by}: nothing to resume, ${again}`
        : `feature ${feature} was started by ${by}, on a pipeline this version cannot resume: finish it on that version, or ${again}`,
    )
    this.history = history
  }
}

/** The runner hit an error the run cannot go on after. */
export class RunnerError extends Error {}

export const isRecordsRefusal = (error: unknown): error is Error =>
  error instanceof RecordError || error instanceof ReplayError || error instanceof RunnerError

export async function clearRecords(
  {
    records,
    runner,
  }: { records: Pick<RecordsPort, 'read' | 'tickets' | 'clear'>; runner: Pick<Runner, 'discard' | 'restartFeature'> },
  {
    feature,
    baseBranch,
    fresh,
    say,
  }: { feature: FeatureName; baseBranch: BranchName; fresh: boolean; say: (line: string) => void },
): Promise<void> {
  const record = await records.read({ feature })
  // A feature with a record refuses a plain run before any ticket's workspace is looked at.
  if (record !== undefined && !fresh) {
    throw refused(feature, { of: `a record`, resumable: true })
  }
  const tickets = [
    ...new Set([
      ...(record === undefined ? [] : ticketsOf(parsePast(record, { feature }).lines)),
      ...(await records.tickets(feature)),
    ]),
  ]
  if (record === undefined && tickets.length === 0) {
    return
  }
  if (!fresh) {
    throw refused(feature, { of: `the records of its tickets ${tickets.join(', ')}`, resumable: false })
  }
  await records.clear(feature)
  for (const ticket of tickets) {
    await runner.discard({ feature, ticket }, baseBranch)
  }
  await runner.restartFeature(feature, baseBranch)
  say(
    `feature ${feature}: restarted from the base branch${tickets.length === 0 ? '' : `, with its tickets ${tickets.join(', ')}`}`,
  )
}

function refused(feature: FeatureName, { of, resumable }: { of: string; resumable: boolean }): RecordError {
  const resume = resumable ? `\`bernard resume ${feature}\` carries it on, ` : ''
  return new RecordError(`feature ${feature} has ${of}: ${resume}\`bernard run --fresh\` clears it and starts again`)
}

export function readFeatureRecords(
  records: Pick<RecordsPort, 'read'>,
  feature: FeatureName,
): Promise<Records | undefined> {
  return readReplayable(feature, (owner) => records.read(owner))
}

export async function readReplayable(
  feature: FeatureName,
  read: (owner: RecordOwner) => Promise<string | undefined>,
): Promise<Records | undefined> {
  const texts = new Map<string | undefined, Promise<string | undefined>>()
  const once = (owner: RecordOwner) => {
    const text = texts.get(owner.ticket) ?? read(owner)
    texts.set(owner.ticket, text)
    return text
  }
  try {
    return await readRecords(feature, once)
  } catch (error) {
    if (!(error instanceof UnparsableError)) {
      throw error
    }
    const history = await readHistory(feature, once).catch(() => undefined)
    throw history === undefined ? error : new PastRecordError(feature, history)
  }
}
