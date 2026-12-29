import { DecisionId, StepId, TicketId } from '@bernard/contracts/ids'
import { AllowedPaths } from '@bernard/contracts/record/record'
import type { HumanEvent } from '@bernard/orchestrator/status/answer'
import type { HumanAnswer } from '@bernard/viewer/shared/actions'

/** The human events `bernard resume` sends. `step.completed` is a run's own. */
const SENT = [
  'gate.approved',
  'gate.changesRequested',
  'pr.merged',
  'retry',
  'allow',
  'decisions.answered',
  'decisions.confirmed',
] as const

/** A human event `bernard resume` sends: to a ticket, or to the feature without one. */
export interface CommandLineEvent {
  ticket?: TicketId
  event: Exclude<Extract<HumanEvent, { type: (typeof SENT)[number] }>, { type: 'allow' }> | AllowRequest
}

/** An allowance as the command line states it: who allowed it is the project's git identity, which the resume adds. */
type AllowRequest = Omit<Extract<HumanEvent, { type: 'allow' }>, 'by'>

/** The command-line option that sends each human event, and the value it takes. */
export const EVENT_OPTIONS = {
  'gate.approved': { option: 'approve' },
  'gate.changesRequested': { option: 'request-changes', value: '"<feedback>"' },
  'pr.merged': { option: 'merged' },
  'step.completed': { option: 'upstream-done' },
  retry: { option: 'retry' },
  allow: { option: 'allow', value: '<path>...' },
  'decisions.answered': { option: 'answer', value: '<decisionId>=<text>' },
  'decisions.confirmed': { option: 'keep' },
} as const satisfies Partial<Record<HumanEvent['type'], EventOption>>

/** The events `bernard resume` does not send. */
const OWN_COMMANDS: Partial<Record<HumanEvent['type'], string>> = {
  block: 'bernard block <feature> --reason <why> [-t <id>]',
  fresh: 'bernard run <feature> -t <id> --fresh',
}

/** The words the command line sends an event with, its value a placeholder. */
function eventFlag(type: HumanEvent['type']): string | undefined {
  const options: Partial<Record<HumanEvent['type'], EventOption>> = EVENT_OPTIONS
  const entry = options[type]
  return entry === undefined ? undefined : words(entry)
}

const DOC_NOTES: Partial<Record<HumanEvent['type'], string>> = {
  'decisions.answered': ', once per decision',
  retry: ' `[--from <step>]`',
}

export function eventDocCell(type: HumanEvent['type']): string {
  const said = OWN_COMMANDS[type] ?? eventFlag(type)
  return said === undefined ? '' : `\`${said}\`${DOC_NOTES[type] ?? ''}`
}

export function flag(type: keyof typeof EVENT_OPTIONS): string {
  return words(EVENT_OPTIONS[type])
}

interface EventOption {
  option: string
  value?: string
}

function words({ option, value }: EventOption): string {
  return value === undefined ? `--${option}` : `--${option} ${value}`
}

/** The options of a command line that send a human event, as `parseArgs` reads them. */
export interface EventValues {
  approve: boolean
  'request-changes'?: string | undefined
  merged: boolean
  retry: boolean
  from?: string | undefined
  allow?: string[] | undefined
  answer?: string[] | undefined
  keep?: boolean | undefined
  ticket?: string | undefined
}

/** A command line that sends a human event wrongly. */
export class UsageError extends Error {}

/** The human event a command line sends: one per `bernard resume`, or none to carry the run on. */
export function parseEvent(command: 'run' | 'resume', values: EventValues): CommandLineEvent | undefined {
  const given = SENT.map((type) => EVENT_OPTIONS[type].option)
    .filter((option) => values[option] !== undefined && values[option] !== false)
    .map((option) => `--${option}`)
  const [flag] = given
  checkFrom(values, flag)
  if (flag === undefined) {
    if (values.ticket !== undefined) {
      throw new UsageError(
        '--ticket names whom an event goes to: add --approve, --request-changes, --merged, --retry, --allow, --answer or --keep',
      )
    }
    return undefined
  }
  if (command === 'run') {
    throw new UsageError(`${flag} belongs to bernard resume: a run answers no human`)
  }
  if (given.length > 1) {
    throw new UsageError(`bernard resume sends one human event per call: ${given.join(', ')}`)
  }
  const ticket = values.ticket === undefined ? {} : { ticket: TicketId.parse(values.ticket) }
  if (values.allow !== undefined) {
    return allowEvent(values, ticket)
  }
  if (values.approve) {
    return { ...ticket, event: { type: 'gate.approved' } }
  }
  if (values.merged) {
    return { ...ticket, event: { type: 'pr.merged' } }
  }
  if (values.retry) {
    return { ...ticket, event: { type: 'retry', ...retryFrom(values) } }
  }
  const feedback = values['request-changes']
  if (feedback !== undefined) {
    if (feedback.trim() === '') {
      throw new UsageError('--request-changes takes the feedback the step receives')
    }
    return { ...ticket, event: { type: 'gate.changesRequested', feedback } }
  }
  return { ...ticket, event: decisionsEvent(values) }
}

function decisionsEvent(values: EventValues): Extract<HumanEvent, { type: `decisions.${string}` }> {
  return values.keep === true
    ? { type: 'decisions.confirmed' }
    : { type: 'decisions.answered', answers: parseAnswers(values.answer ?? []) }
}

function checkFrom(values: EventValues, flag: string | undefined): void {
  if (values.from !== undefined && flag !== '--retry') {
    throw new UsageError('--from belongs to --retry: it names the step a parked ticket is retried from')
  }
}

function retryFrom(values: EventValues): { from?: StepId } {
  if (values.from === undefined) {
    return {}
  }
  if (values.ticket === undefined) {
    throw new UsageError('--from needs --ticket: a ticket is retried from one of its own steps')
  }
  const from = StepId.safeParse(values.from)
  if (!from.success) {
    throw new UsageError(`--from takes a step: ${from.error.issues.map(({ message }) => message).join('; ')}`)
  }
  return { from: from.data }
}

function allowEvent(values: EventValues, ticket: { ticket?: TicketId }): CommandLineEvent {
  if (values.ticket === undefined) {
    throw new UsageError('--allow needs --ticket: an allowance holds for one ticket only')
  }
  const paths = AllowedPaths.safeParse(values.allow)
  if (!paths.success) {
    throw new UsageError(`--allow takes paths: ${paths.error.issues.map(({ message }) => message).join('; ')}`)
  }
  return { ...ticket, event: { type: 'allow', paths: paths.data } }
}

function parseAnswers(pairs: string[]): Map<DecisionId, string> {
  const answers = pairs.map((pair): [DecisionId, string] => {
    const split = pair.indexOf('=')
    if (split < 1) {
      throw new UsageError(`--answer takes <decisionId>=<text>: ${pair}`)
    }
    return [DecisionId.parse(pair.slice(0, split)), pair.slice(split + 1)]
  })
  const seen = new Set<string>()
  const repeated: string[] = []
  for (const [id] of answers) {
    if (seen.has(id)) {
      repeated.push(id)
    }
    seen.add(id)
  }
  if (repeated.length > 0) {
    throw new UsageError(`--answer answers each decision once: ${[...new Set(repeated)].join(', ')}`)
  }
  return new Map(answers)
}

export function commandLineEvent(ticket: TicketId | undefined, answer: HumanAnswer): CommandLineEvent {
  const to = ticket === undefined ? {} : { ticket }
  if (answer.type === 'decisions.answered') {
    const answers = Object.entries(answer.answers).map(([id, text]): [DecisionId, string] => [
      DecisionId.parse(id),
      text,
    ])
    return { ...to, event: { type: answer.type, answers: new Map(answers) } }
  }
  return { ...to, event: answer }
}

export function eventArgs({ ticket, event }: CommandLineEvent): string[] {
  const to = ticket === undefined ? [] : ['-t', ticket]
  if (event.type === 'gate.changesRequested') {
    return [...to, `--request-changes=${event.feedback}`]
  }
  if (event.type === 'decisions.answered') {
    return [...to, ...[...event.answers].map(([id, text]) => `--answer=${id}=${text}`)]
  }
  if (event.type === 'allow') {
    return [...to, ...event.paths.map((path) => `--allow=${path}`)]
  }
  if (event.type === 'retry' && event.from !== undefined) {
    return [...to, '--retry', `--from=${event.from}`]
  }
  return [...to, `--${EVENT_OPTIONS[event.type].option}`]
}
