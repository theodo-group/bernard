import { ActorId } from '@bernard/contracts/actor-id'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { FactoryVersion } from '@bernard/contracts/record/record'
import type { TrackedKeys } from '#orchestrator/ports.ts'
import type { StepOutcome } from '#orchestrator/step/step.ts'
import type { TicketRef } from '#orchestrator/ticket/ticket-ref.ts'
import { parseRecord, type ReadLine, type RecordLine, settledOutcome } from './layout.ts'

/** A feature's records as read back: the feature's own, and each ticket's by its id. */
export interface Records {
  feature: RecordLine[]
  tickets: Record<TicketId, RecordLine[]>
}

export interface ReadRecords {
  feature: ReadLine[]
  tickets: Record<TicketId, ReadLine[]>
}

/** What a feature starts from: what its record's first line holds. */
export interface Start {
  name: string
  pipeline: Pipeline
  slug?: string
  trackerKey?: string
  input?: string
  factory?: FactoryVersion
}

export function startOf(feature: FeatureName, records: Records): Start {
  const [first] = records.feature
  if (first?.kind !== 'start') {
    throw new Error(`the record of feature ${feature} does not start with its pipeline`)
  }
  return {
    name: first.name,
    pipeline: first.pipeline,
    ...(first.slug !== undefined && { slug: first.slug }),
    ...(first.trackerKey !== undefined && { trackerKey: first.trackerKey }),
    ...(first.input !== undefined && { input: first.input }),
    ...(first.factory !== undefined && { factory: first.factory }),
  }
}

/**
 * A feature's records, its own log then each ticket's, each read through `read`. Undefined when the feature has
 * no record.
 */
export async function readRecords(
  feature: FeatureName,
  read: (actorId: ActorId) => Promise<string | undefined>,
): Promise<Records | undefined> {
  const actorId = new ActorId(feature)
  const text = await read(actorId)
  if (text === undefined || text.trim() === '') {
    return undefined
  }
  const records: Records = { feature: parseRecord(text, actorId), tickets: {} }
  for (const ticket of ticketsOf(records.feature)) {
    const ticketActorId = ActorId.forTicket(feature, ticket)
    records.tickets[ticket] = parseRecord((await read(ticketActorId)) ?? '', ticketActorId)
  }
  return records
}

/** The tickets the feature's `tickets` step returned, as its record holds them. */
export function ticketsOf(feature: ReadLine[]): TicketId[] {
  return (lastPassedTickets(feature) ?? []).map((ticket) => ticket.id)
}

/** The tracker keys a feature's record holds: the feature's, in its start line, and those of its tickets. */
export function trackerKeysOf({
  start,
  lines: feature,
}: {
  start: { trackerKey?: string | undefined }
  lines: ReadLine[]
}): string[] {
  return [
    ...(start.trackerKey !== undefined ? [start.trackerKey] : []),
    ...(lastPassedTickets(feature) ?? []).flatMap((ticket) => ticket.trackerKey ?? []),
    ...Object.values(trackedKeys(feature)).flatMap((key) => key ?? []),
  ]
}

export function trackedKeys(feature: ReadLine[]): TrackedKeys {
  const keys: TrackedKeys = {}
  for (const line of feature) {
    if (line.kind === 'tracked') {
      keys[line.ticket] = line.trackerKey
    }
  }
  return keys
}

/** The tickets of the feature's last passed `tickets` step, or undefined when none passed. */
function lastPassedTickets(feature: ReadLine[]): TicketRef[] | undefined {
  return lastPassedTicketsAttempt(feature)?.tickets
}

/**
 * The attempt of the feature's last passed `tickets` step, the one that created its tickets, with those tickets.
 * Undefined when none passed.
 */
export function lastPassedTicketsAttempt(feature: ReadLine[]): { attempt: number; tickets: TicketRef[] } | undefined {
  const settled = lastPassedAttempt(feature, 'tickets')
  if (settled === undefined) {
    return undefined
  }
  if (settled.outcome.tickets === undefined) {
    throw new Error('the record holds a passed tickets step without tickets')
  }
  return { attempt: settled.attempt, tickets: settled.outcome.tickets }
}

/** The last passed attempt of a step of the feature, with its outcome. Undefined when none passed. */
export function lastPassedAttempt(
  feature: ReadLine[],
  step: string,
): { attempt: number; outcome: StepOutcome } | undefined {
  const last = feature.findLast((line) => {
    const settled = settledOutcome(line)
    return settled?.step === step && settled.outcome.result === 'passed'
  })
  return last === undefined ? undefined : settledOutcome(last)
}
