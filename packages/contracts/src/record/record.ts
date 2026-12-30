import { z } from 'zod'
import { AgentDecisionSchema } from '#contracts/handoffs/handoff.ts'
import { DecisionId, StepId, TicketId } from '#contracts/ids.ts'
import { parseJson } from '#contracts/json.ts'
import { PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { Effort, ModelTier } from '#contracts/step/step.ts'
import { RecordedPipelineSchema } from './recorded-pipeline.ts'
import { UsageSchema } from './usage.ts'

export const TicketRefSchema = z.object({
  id: TicketId,
  title: z.string().optional(),
  dependsOn: z.array(TicketId),
  graph: z.string().optional(),
  trackerKey: z.string().optional(),
})

const isAllowable = (path: string) =>
  path.trim() !== '' &&
  !path.startsWith('/') &&
  !/^[a-zA-Z]:[\\/]/.test(path) &&
  !path.split(/[\\/]/).some((segment) => segment === '..' || segment === '.pipeline')

/** The paths a human allows a ticket's steps to write: relative globs, never a parent folder or a record (IDR write-scope). */
export const AllowedPaths = z.array(
  z.string().refine(isAllowable, 'must be a relative path, with no `..` segment and not under `.pipeline/`'),
)

const OUTCOME = {
  result: z.enum(['passed', 'failed', 'blocked']),
  failureClass: z.string().optional(),
  error: z.string().optional(),
  tickets: z.array(TicketRefSchema).optional(),
  slug: z.string().optional(),
  restored: z.array(z.string()).optional(),
}

export const StepOutcomeSchema = z.object({ ...OUTCOME, decisions: z.array(AgentDecisionSchema) })

/** A question a past run's step returned, before decisions replaced them: read, never written (ADR-0075, ADR-0081). */
const PastOpenQuestionSchema = z.object({
  id: DecisionId,
  question: z.string(),
  context: z.string().optional(),
  options: z.array(z.string()).optional(),
})

// Warning: a past run's outcome held `openQuestions`, questions with no choice, instead of `decisions` (ADR-0081): a
// read keeps them, a write or a resume never takes them.
export const PastStepOutcomeSchema = z
  .object({
    ...OUTCOME,
    decisions: z.array(AgentDecisionSchema).optional(),
    openQuestions: z.array(PastOpenQuestionSchema).optional(),
  })
  .transform(({ decisions = [], ...outcome }) => ({ ...outcome, decisions }))

const DECISION = { step: StepId, ticket: TicketId.optional(), detail: z.string() }

export const DecisionSchema = z.discriminatedUnion('kind', [
  z.object({
    ...DECISION,
    kind: z.literal('agent'),
    attempt: z.int(),
    id: DecisionId,
    question: z.string(),
    choice: z.string(),
    why: z.string(),
    options: z.array(z.string()).optional(),
    answer: z.string().optional(),
    status: z.enum(['taken-alone', 'confirmed', 'changed']),
  }),
  z.object({ ...DECISION, kind: z.literal('auto-approval') }),
])
export type RecordedDecision = z.output<typeof DecisionSchema>

export const PastDecisionSchema = z.union([
  DecisionSchema,
  z.object({ ...DECISION, kind: z.literal('open-questions') }),
])

const answered = {
  type: z.literal('decisions.answered'),
  answers: z.record(z.string(), z.string()),
  step: StepId.optional(),
}

const confirmed = { type: z.literal('decisions.confirmed'), step: StepId.optional() }

const recordedEvents = (outcome: typeof StepOutcomeSchema | typeof PastStepOutcomeSchema) =>
  [
    z.object({ type: z.literal('gate.approved') }),
    z.object({ type: z.literal('gate.changesRequested'), feedback: z.string(), step: StepId.optional() }),
    z.object({ type: z.literal('pr.merged') }),
    z.object({ type: z.literal('step.completed'), outcome }),
    z.object(answered),
    z.object(confirmed),
    z.object({ type: z.literal('retry'), from: StepId.optional(), step: StepId.optional() }),
    z.object({ type: z.literal('fresh') }),
    z.object({ type: z.literal('allow'), paths: AllowedPaths, by: z.string(), step: StepId.optional() }),
    z.object({
      type: z.literal('block'),
      reason: z.string(),
      byFeature: z.literal(true).optional(),
      parked: z.array(TicketId).optional(),
      step: StepId.optional(),
    }),
  ] as const

const RecordedEventSchema = z.discriminatedUnion('type', recordedEvents(StepOutcomeSchema))
export type RecordedEvent = z.output<typeof RecordedEventSchema>

const PastRecordedEventSchema = z.discriminatedUnion('type', [
  ...recordedEvents(PastStepOutcomeSchema),
  z.object({ ...answered, type: z.literal('questions.answered') }),
])

const FactoryVersionSchema = z.object({ version: z.string(), overlay: z.string().optional() })
export type FactoryVersion = z.output<typeof FactoryVersionSchema>

// The runner stamps each line it commits with when it wrote it.
const STAMP = { at: z.iso.datetime().optional() }

// Warning: numbers and names only: a record line never holds request, output or error text (ADR-0042).
const SESSION = {
  usage: UsageSchema.optional(),
  model: z.string().optional(),
  tier: ModelTier.optional(),
  effort: Effort.optional(),
}

const START = {
  ...STAMP,
  kind: z.literal('start'),
  name: z.string(),
  slug: z.string().optional(),
  trackerKey: z.string().optional(),
  input: z.string().optional(),
  factory: FactoryVersionSchema.optional(),
}

const StartLineSchema = z.object({ ...START, pipeline: PipelineSchema })

const PastStartSchema = z.object({ ...START, pipeline: RecordedPipelineSchema })
export type PastStart = z.output<typeof PastStartSchema>

const progressLines = <
  Outcome extends typeof StepOutcomeSchema | typeof PastStepOutcomeSchema,
  Event extends typeof RecordedEventSchema | typeof PastRecordedEventSchema,
  Decision extends typeof DecisionSchema | typeof PastDecisionSchema,
>({
  outcome,
  event,
  decision,
}: {
  outcome: Outcome
  event: Event
  decision: Decision
}) =>
  z.discriminatedUnion('kind', [
    z.object({
      ...STAMP,
      kind: z.literal('result'),
      step: StepId,
      attempt: z.int(),
      outcome,
      scopeCheck: z.object({ checkpoint: z.string() }).optional(),
      ...SESSION,
    }),
    z
      .object({
        ...STAMP,
        kind: z.literal('scope'),
        step: StepId,
        attempt: z.int(),
        outcome: outcome.optional(),
        error: z.string().optional(),
        restart: z.literal(true).optional(),
      })
      .refine(
        ({ outcome, error, restart }) => [outcome, error, restart].filter((field) => field !== undefined).length === 1,
        'a scope line holds exactly one of outcome, error and restart',
      ),
    z.object({
      ...STAMP,
      kind: z.literal('crash'),
      step: StepId,
      attempt: z.int(),
      error: z.string(),
      ...SESSION,
    }),
    z.object({ ...STAMP, kind: z.literal('event'), event }),
    z.object({ ...STAMP, kind: z.literal('decision'), decision }),
    z.object({ ...STAMP, kind: z.literal('landed'), ticket: TicketId }),
    z.object({ ...STAMP, kind: z.literal('tracked'), ticket: TicketId, trackerKey: z.string().min(1) }),
  ])

const ProgressLineSchema = progressLines({
  outcome: StepOutcomeSchema,
  event: RecordedEventSchema,
  decision: DecisionSchema,
})

// Warning: what reads a past record takes the outcomes, answers and decisions of a run older than decisions (ADR-0075).
const PastProgressLineSchema = progressLines({
  outcome: PastStepOutcomeSchema,
  event: PastRecordedEventSchema,
  decision: PastDecisionSchema,
})
export type PastProgressLine = z.output<typeof PastProgressLineSchema>

const RecordLineSchema = z.discriminatedUnion('kind', [StartLineSchema, ...ProgressLineSchema.options])
export type RecordLine = z.output<typeof RecordLineSchema>

const linesOf = (text: string) => text.split('\n').filter((line) => line.trim() !== '')

const lineOf = (file: string, index: number) => `${file}, line ${index + 1},`

export function parseRecordLines(text: string, file: string): RecordLine[] {
  return linesOf(text).map((line, index) => parseJson(RecordLineSchema, { text: line, file: lineOf(file, index) }))
}

export function parsePastProgressLines(text: string, file: string): PastProgressLine[] {
  return linesOf(text).map((line, index) =>
    parseJson(PastProgressLineSchema, { text: line, file: lineOf(file, index) }),
  )
}

export function parsePastLog(text: string, file: string): { start: PastStart; lines: PastProgressLine[] } {
  const [first = '', ...rest] = linesOf(text)
  return {
    start: parseJson(PastStartSchema, { text: first, file: lineOf(file, 0) }),
    lines: rest.map((line, index) => parseJson(PastProgressLineSchema, { text: line, file: lineOf(file, index + 1) })),
  }
}
