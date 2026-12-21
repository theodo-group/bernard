import { z } from 'zod'
import { OpenQuestionSchema } from './handoff.ts'
import { StepId, TicketId } from './ids.ts'
import { parseJson } from './json.ts'
import { PipelineSchema } from './pipeline.ts'
import { RecordedPipelineSchema } from './recorded-pipeline.ts'
import { Effort, ModelTier } from './step.ts'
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

/** The paths a human allows a ticket's steps to write: relative globs, never a parent folder or a record (ADR-0014). */
export const AllowedPaths = z.array(
  z.string().refine(isAllowable, 'must be a relative path, with no `..` segment and not under `.pipeline/`'),
)

export const StepOutcomeSchema = z.object({
  result: z.enum(['passed', 'failed', 'blocked']),
  failureClass: z.string().optional(),
  error: z.string().optional(),
  openQuestions: z.array(OpenQuestionSchema),
  tickets: z.array(TicketRefSchema).optional(),
  slug: z.string().optional(),
  restored: z.array(z.string()).optional(),
})

export const DecisionSchema = z.object({
  step: StepId,
  ticket: TicketId.optional(),
  kind: z.enum(['open-questions', 'auto-approval']),
  detail: z.string(),
})

const RecordedEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('gate.approved') }),
  z.object({ type: z.literal('gate.changesRequested'), feedback: z.string(), step: StepId.optional() }),
  z.object({ type: z.literal('pr.merged') }),
  z.object({ type: z.literal('step.completed'), outcome: StepOutcomeSchema }),
  z.object({
    type: z.literal('questions.answered'),
    answers: z.record(z.string(), z.string()),
    step: StepId.optional(),
  }),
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
])
export type RecordedEvent = z.output<typeof RecordedEventSchema>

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

const ProgressLineSchema = z.discriminatedUnion('kind', [
  z.object({
    ...STAMP,
    kind: z.literal('result'),
    step: StepId,
    attempt: z.int(),
    outcome: StepOutcomeSchema,
    scopeCheck: z.object({ checkpoint: z.string() }).optional(),
    ...SESSION,
  }),
  z
    .object({
      ...STAMP,
      kind: z.literal('scope'),
      step: StepId,
      attempt: z.int(),
      outcome: StepOutcomeSchema.optional(),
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
  z.object({ ...STAMP, kind: z.literal('event'), event: RecordedEventSchema }),
  z.object({ ...STAMP, kind: z.literal('decision'), decision: DecisionSchema }),
  z.object({ ...STAMP, kind: z.literal('landed'), ticket: TicketId }),
  z.object({ ...STAMP, kind: z.literal('tracked'), ticket: TicketId, trackerKey: z.string().min(1) }),
])
export type ProgressLine = z.output<typeof ProgressLineSchema>

const RecordLineSchema = z.discriminatedUnion('kind', [StartLineSchema, ...ProgressLineSchema.options])
export type RecordLine = z.output<typeof RecordLineSchema>

const linesOf = (text: string) => text.split('\n').filter((line) => line.trim() !== '')

const lineOf = (file: string, index: number) => `${file}, line ${index + 1},`

export function parseRecordLines(text: string, file: string): RecordLine[] {
  return linesOf(text).map((line, index) => parseJson(RecordLineSchema, { text: line, file: lineOf(file, index) }))
}

export function parseProgressLines(text: string, file: string): ProgressLine[] {
  return linesOf(text).map((line, index) => parseJson(ProgressLineSchema, { text: line, file: lineOf(file, index) }))
}

export function parsePastLog(text: string, file: string): { start: PastStart; lines: ProgressLine[] } {
  const [first = '', ...rest] = linesOf(text)
  return {
    start: parseJson(PastStartSchema, { text: first, file: lineOf(file, 0) }),
    lines: rest.map((line, index) => parseJson(ProgressLineSchema, { text: line, file: lineOf(file, index + 1) })),
  }
}
