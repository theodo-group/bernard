import { ActorId } from '@bernard/contracts/actor-id'
import type { BranchName, FeatureName, TicketId } from '@bernard/contracts/ids'
import { UnparsableError } from '@bernard/contracts/json'
import { type History, outcomeOf, readHistory } from '@bernard/orchestrator/history/history'
import { parseProgress } from '@bernard/orchestrator/record/layout'
import { type Records, readRecords, ticketsOf } from '@bernard/orchestrator/record/records'
import { z } from 'zod'
import type { Runner } from '#cli/runners/runner.ts'
import type { RecordReads, RecordsPort } from './port.ts'

/** A feature's records forbid what was asked: run one that has a record, or resume one that has none. */
export class RecordError extends Error {}

export class NoRecordError extends RecordError {}

export class ReplayError extends Error {}

/** The feature's records read, but the pipeline they started with is one this Bernard cannot run. */
export class PastRecordError extends RecordError {
  readonly history: History

  constructor(feature: FeatureName, { history, ranSkills }: { history: History; ranSkills: boolean }) {
    const version = history.start.factory?.version
    const by = version === undefined ? 'another version of Bernard' : `Bernard ${version}`
    const again = `start it again from scratch with \`bernard run ${feature} --fresh\``
    const why = ranSkills
      ? 'whose agent steps ran skills: this version starts each agent step from the prompt the config gives it, and cannot resume them'
      : 'on a pipeline this version cannot resume'
    super(
      outcomeOf(history).ended
        ? `feature ${feature} is done, run by ${by}: nothing to resume, ${again}`
        : `feature ${feature} was started by ${by}, ${why}: finish it on that version, or ${again}`,
    )
    this.history = history
  }
}

/** The runner hit an error the run cannot go on after. */
export class RunnerError extends Error {}

export const isRecordsRefusal = (error: unknown): error is Error =>
  error instanceof RecordError || error instanceof ReplayError || error instanceof RunnerError

export async function featureTaken(
  records: Pick<RecordReads, 'read' | 'tickets'>,
  feature: FeatureName,
): Promise<boolean> {
  return (await records.read(new ActorId(feature))) !== undefined || (await records.tickets(feature)).length > 0
}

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
  if (!(await featureTaken(records, feature))) {
    return
  }
  const actorId = new ActorId(feature)
  const record = await records.read(actorId)
  // A feature with a record refuses a plain run before any ticket's workspace is looked at.
  if (record !== undefined && !fresh) {
    throw refused(feature, { of: `a record`, resumable: true })
  }
  const tickets = [
    ...new Set([
      ...(record === undefined ? [] : listedTickets(record, { actorId, say })),
      ...(await records.tickets(feature)),
    ]),
  ]
  if (!fresh) {
    throw refused(feature, { of: `the records of its tickets ${tickets.join(', ')}`, resumable: false })
  }
  await records.clear(feature)
  for (const ticket of tickets) {
    await runner.discard(ActorId.forTicket(feature, ticket), baseBranch)
  }
  await runner.restartFeature(feature, baseBranch)
  say(
    `feature ${feature}: restarted from the base branch${tickets.length === 0 ? '' : `, with its tickets ${tickets.join(', ')}`}`,
  )
}

/** The tickets the record lists on the lines that parse: a corrupt one must not keep a feature from starting again. */
function listedTickets(
  record: string,
  { actorId, say }: { actorId: ActorId; say: (line: string) => void },
): TicketId[] {
  let unread = false
  const lines = record
    .split('\n')
    .slice(1)
    .flatMap((line) => {
      try {
        return parseProgress(line, actorId)
      } catch (error) {
        if (!(error instanceof UnparsableError)) {
          throw error
        }
        unread = true
        return []
      }
    })
  if (unread) {
    say(
      `feature ${actorId.feature}: part of its record does not parse: a ticket listed only there keeps its working copy`,
    )
  }
  return ticketsOf(lines)
}

function refused(feature: FeatureName, { of, resumable }: { of: string; resumable: boolean }): RecordError {
  const resume = resumable ? `\`bernard resume ${feature}\` carries it on, ` : ''
  return new RecordError(`feature ${feature} has ${of}: ${resume}\`bernard run --fresh\` clears it and starts again`)
}

export function readFeatureRecords(
  records: Pick<RecordsPort, 'read'>,
  feature: FeatureName,
): Promise<Records | undefined> {
  return readReplayable(feature, (actorId) => records.read(actorId))
}

export async function readReplayable(
  feature: FeatureName,
  read: (actorId: ActorId) => Promise<string | undefined>,
): Promise<Records | undefined> {
  const texts = new Map<string | undefined, Promise<string | undefined>>()
  const once = (actorId: ActorId) => {
    const text = texts.get(actorId.ticket) ?? read(actorId)
    texts.set(actorId.ticket, text)
    return text
  }
  try {
    return await readRecords(feature, once)
  } catch (error) {
    if (!(error instanceof UnparsableError)) {
      throw error
    }
    const history = await readHistory(feature, once).catch(() => undefined)
    throw history === undefined
      ? error
      : new PastRecordError(feature, { history, ranSkills: ranSkills(await once(new ActorId(feature))) })
  }
}

const NOT_SKILL_KEYS = ['prompt', 'gate', 'segment', 'parallel', 'command', 'script', 'interactive']

const RawGraphSchema = z.object({ steps: z.record(z.string(), z.record(z.string(), z.unknown())) }).catch({ steps: {} })
const RawStartSchema = z.object({
  pipeline: z.object({
    upstream: RawGraphSchema.optional(),
    downstream: RawGraphSchema.optional(),
    delivery: z
      .object({
        segments: z.record(z.string(), RawGraphSchema).catch({}),
        graphs: z.record(z.string(), RawGraphSchema).catch({}),
      })
      .catch({ segments: {}, graphs: {} }),
  }),
})

function ranSkills(text: string | undefined): boolean {
  let line: unknown
  try {
    line = JSON.parse(text?.split('\n', 1)[0] ?? '')
  } catch {
    return false
  }
  const start = RawStartSchema.safeParse(line)
  if (!start.success) {
    return false
  }
  const { upstream, downstream, delivery } = start.data.pipeline
  return [upstream, downstream, ...Object.values(delivery.segments), ...Object.values(delivery.graphs)]
    .flatMap((graph) => Object.values(graph?.steps ?? {}))
    .some((step) => NOT_SKILL_KEYS.every((key) => !Object.hasOwn(step, key)))
}
