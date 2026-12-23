import { ActorRef } from '@bernard/contracts/actor-ref'
import { DecisionId, FeatureName, type StepId, TicketId } from '@bernard/contracts/ids'
import { insideBase } from '@bernard/contracts/path'
import { CALL_SEPARATOR } from '@bernard/contracts/pipeline/segment-call'
import {
  type PastProgressLine,
  type PastStart,
  parsePastLog,
  parsePastProgressLines,
  parseRecordLines,
  type RecordedEvent as RecordedEventSchema,
  type RecordLine as RecordLineSchemaOutput,
} from '@bernard/contracts/record/record'
import type { HumanEvent } from '#orchestrator/status/answer.ts'
import type { StepOutcome } from '#orchestrator/step/step.ts'

/**
 * One line of a record's log (IDR records-and-resume). The records are the run's event log: every line but a
 * decision moves a machine, and the feature's first line holds the pipeline the run started with and its name (IDR pipeline-graph), and the slug
 * of its feature branch when the branch was named before the run (IDR branches-and-pull-requests), and, for a feature started from a
 * tracker issue, the issue's key and the feature input, and the factory version and overlay commit it ran with.
 */
export type RecordLine = RecordLineSchemaOutput

export type ReadLine = RecordLine | PastProgressLine

/**
 * The step's outcome once final: a `result` line's, unless its scope check is pending, then the `scope` line's that
 * settled it; a `scope` line that holds an error or a restart settles nothing.
 */
export function settledOutcome(line: ReadLine): { step: StepId; attempt: number; outcome: StepOutcome } | undefined {
  if (line.kind === 'result' && line.scopeCheck === undefined) {
    return line
  }
  return line.kind === 'scope' && line.outcome !== undefined ? { ...line, outcome: line.outcome } : undefined
}

/** A human event as its record's JSON line carries it: the answers as an object. */
export type RecordedEvent = RecordedEventSchema

export function recordedEvent(event: HumanEvent, step: StepId | undefined): RecordedEvent {
  const at = step === undefined ? {} : { step }
  switch (event.type) {
    case 'decisions.answered':
      return { type: event.type, answers: Object.fromEntries(event.answers), ...at }
    case 'decisions.confirmed':
    case 'retry':
    case 'allow':
    case 'block':
    case 'gate.changesRequested':
      return { ...event, ...at }
    default:
      return event
  }
}

export function humanEvent(event: RecordedEvent): HumanEvent {
  if (event.type === 'decisions.answered') {
    return {
      type: event.type,
      answers: new Map(Object.entries(event.answers).map(([id, text]) => [DecisionId.parse(id), text])),
    }
  }
  if ('step' in event) {
    const { step: _step, ...sent } = event
    return sent
  }
  return event
}

/** Whose record a line goes to: a ticket's, or the feature's for its upstream steps. */
export interface RecordOwner {
  feature: FeatureName
  ticket?: TicketId
}

/** Where an owner's record lives in the project's repo: `<features>/<feature>/.pipeline/<ticket>/` (IDR records-and-resume). */
export function recordDir(features: string, owner: RecordOwner): string {
  return dirOf(features, { feature: owner.feature, record: ActorRef.of(owner).name })
}

export function attemptDir(
  features: string,
  { owner, step, attempt }: { owner: RecordOwner; step: string; attempt: number },
): string {
  return `${recordDir(features, owner)}/${attemptFolder({ step, attempt })}`
}

/** The name of an attempt's folder in its record: `<step>-<attempt>`. */
function attemptFolder({ step, attempt }: { step: string; attempt: number }): string {
  return `${step}-${attempt}`
}

function attemptOfFolder(folder: string): { step: string; attempt: number } | undefined {
  const [, step, attempt] = /^(.+)-(\d+)$/.exec(folder) ?? []
  return step === undefined || attempt === undefined ? undefined : { step, attempt: Number(attempt) }
}

/**
 * The handoff file of the latest attempt of a step of a segment call, among the `folders` of a record, from the
 * record's folder: `<call>--<step>-<attempt>/handoff.json`. Undefined when the step has no attempt there.
 */
export function latestHandoff(folders: string[], { call, step }: { call: string; step: string }): string | undefined {
  const name = `${call}${CALL_SEPARATOR}${step}`
  const attempts = folders.flatMap((folder) => {
    const at = attemptOfFolder(folder)
    return at?.step === name ? [at.attempt] : []
  })
  return attempts.length === 0
    ? undefined
    : `${attemptFolder({ step: name, attempt: Math.max(...attempts) })}/${HANDOFF_FILE}`
}

const HANDOFF_FILE = 'handoff.json'

/** The step and attempt whose folder `path` is in, as {@link attemptDir} lays it out, or undefined for a path outside an attempt's folder. */
export function attemptOfPath(
  features: string,
  { owner, path }: { owner: RecordOwner; path: string },
): { step: string; attempt: number } | undefined {
  const prefix = `${recordDir(features, owner)}/`
  if (!path.startsWith(prefix)) {
    return undefined
  }
  const [folder = '', ...rest] = path.slice(prefix.length).split('/')
  return rest.length === 0 ? undefined : attemptOfFolder(folder)
}

export function featureFile(features: string, { feature, file }: { feature: string; file: string }): string {
  return `${features}/${insideBase(feature, 'the feature')}/${insideBase(file, 'the file')}`
}

function dirOf(features: string, { feature, record }: { feature: string; record: string }): string {
  return `${features}/${insideBase(feature, 'the feature')}/.pipeline/${insideBase(record, 'the ticket')}`
}

/** The record's log, one JSON line per event: `<record>/log.jsonl`. */
export function recordLog(features: string, owner: RecordOwner): string {
  return logOf(features, { feature: owner.feature, record: ActorRef.of(owner).name })
}

function logOf(features: string, { feature, record }: { feature: string; record: string }): string {
  return `${dirOf(features, { feature, record })}/log.jsonl`
}

/** The feature whose own record's log `path` is, as {@link recordLog} lays it out, or undefined for any other path. */
export function featureOfRecordLog(features: string, path: string): FeatureName | undefined {
  const [prefix = '', suffix = ''] = recordLog(features, { feature: FEATURE_PLACEHOLDER }).split(FEATURE_PLACEHOLDER)
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) {
    return undefined
  }
  const feature = path.slice(prefix.length, path.length - suffix.length)
  return feature === '' || feature.includes('/') ? undefined : FeatureName.parse(feature)
}

const FEATURE_PLACEHOLDER = FeatureName.parse('<feature>')

/** The ticket whose record's log `path` is, in the feature's folder, or undefined for any other path, the feature's own log included. */
export function ticketOfRecordLog(
  features: string,
  { feature, path }: { feature: FeatureName; path: string },
): TicketId | undefined {
  const [prefix = '', suffix = ''] = logOf(features, { feature, record: TICKET_PLACEHOLDER }).split(TICKET_PLACEHOLDER)
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) {
    return undefined
  }
  const ticket = path.slice(prefix.length, path.length - suffix.length)
  return ticket === '' || ticket === new ActorRef(feature).name || ticket.includes('/')
    ? undefined
    : TicketId.parse(ticket)
}

const TICKET_PLACEHOLDER = '<ticket>'

/** The lines of a record's log. A line that does not parse is an error naming the record's file, the line and the field. */
export function parseRecord(text: string, owner: RecordOwner): RecordLine[] {
  return parseRecordLines(text, logNameOf(owner))
}

const logNameOf = (owner: RecordOwner) =>
  logOf('<features>', { feature: owner.feature, record: ActorRef.of(owner).name })

export function parsePast(text: string, owner: RecordOwner): { start: PastStart; lines: PastProgressLine[] } {
  return parsePastLog(text, logNameOf(owner))
}

export function parseProgress(text: string, owner: RecordOwner): PastProgressLine[] {
  return parsePastProgressLines(text, logNameOf(owner))
}

/**
 * The furthest of a record's copies: a record only grows, so each copy is a prefix of the furthest. A ticket's
 * branch lags behind the feature's when the run landed lines its workspace never pushed.
 */
export function furthestRecord(copies: string[]): string {
  const lines = (text: string) => text.split('\n').filter((line) => line.trim() !== '').length
  return copies.reduce((furthest, copy) => (lines(copy) > lines(furthest) ? copy : furthest), '')
}

export function describeLine(line: RecordLine): string {
  if (line.kind === 'result' || line.kind === 'crash') {
    return `the ${line.kind} of ${line.step} #${line.attempt}`
  }
  if (line.kind === 'scope') {
    return `the scope check of ${line.step} #${line.attempt}`
  }
  if (line.kind === 'event') {
    return `the event ${line.event.type}`
  }
  return `a ${line.kind} line`
}
