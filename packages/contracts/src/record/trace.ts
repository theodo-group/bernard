import { z } from 'zod'
import { SupervisorKind } from '#contracts/config.ts'
import { AttemptId, StepId, TicketId, WorkId } from '#contracts/ids.ts'
import { PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { Effort, ModelTier, StateName } from '#contracts/step/step.ts'
import { StepRequestJsonSchema } from '#contracts/step/step-request.ts'
import { TRACKER_EVENTS } from '#contracts/tracker.ts'
import {
  DecisionSchema,
  PastDecisionSchema,
  PastStepOutcomeSchema,
  StepOutcomeSchema,
  TicketRefSchema,
} from './record.ts'
import { RecordedPipelineSchema } from './recorded-pipeline.ts'
import { GATE_EVENTS, WaitingSchema } from './snapshot.ts'
import { UsageSchema } from './usage.ts'

const STAMPED = { at: z.string() }

const RunPipelineEventSchema = z.object({
  ...STAMPED,
  type: z.literal('run.pipeline'),
  /** The name of the pipeline, as the config declares it (IDR pipeline-graph). */
  pipelineName: z.string(),
  pipeline: PipelineSchema,
  /** The harness the project runs, as the config names it. Absent from a trace written before it was recorded. */
  harness: z.string().optional(),
  branches: z.strictObject({ feature: z.string(), ticket: z.string() }).optional(),
})

const RunEndEventSchema = z.object({
  ...STAMPED,
  type: z.literal('run.end'),
  status: z.enum(['done', 'stalled', 'failed', 'interrupted']),
  /** Where each pipeline actor stopped, when the run stalled. */
  waiting: z.array(z.string()),
  done: z.array(z.string()),
  /** What stopped the run, when it failed. */
  error: z.string().optional(),
})

const STARTING_EVENTS = z.enum([
  ...GATE_EVENTS,
  'decisions.answered',
  'decisions.confirmed',
  'retry',
  'allow',
  'block',
  'fresh',
])

const AttemptViewSchema = {
  step: StepId,
  attempt: z.number(),
  crashes: z.number(),
  startedOn: STARTING_EVENTS.optional(),
}

const ActorViewSchema = z.union([
  z.object({ state: z.literal('done') }),
  z.object({ state: z.literal('not started'), after: z.array(TicketId) }),
  z.object({ state: z.literal('tracking') }),
  z.object({ state: z.literal('running'), ...AttemptViewSchema }),
  z.object({ state: z.literal('left'), ...AttemptViewSchema }),
  z.object({ state: z.literal('queued'), ...AttemptViewSchema, place: z.int() }),
  WaitingSchema.and(z.object({ state: z.literal('waiting'), step: StateName, retrySteps: z.array(StepId).optional() })),
])

/** An actor's active state paths or its view changed. `actor` is `feature` or `ticket-<id>`. */
const StateEventSchema = z.object({
  ...STAMPED,
  type: z.literal('state'),
  actor: z.string(),
  paths: z.string(),
  view: ActorViewSchema,
})

const DecisionEventSchema = z.object({
  ...STAMPED,
  type: z.literal('decision'),
  actor: z.string(),
  decision: DecisionSchema,
})

/**
 * A human event: one `bernard run` sent on a human's behalf, for an interactive step done beforehand, or one
 * `bernard resume` sent from its command line, to the ticket it names or to the feature.
 */
const HumanEventSchema = z.object({
  ...STAMPED,
  type: z.literal('human'),
  step: StepId.optional(),
  ticket: TicketId.optional(),
  event: z.string(),
})

/** The feature's tickets, once its machine knows them, whether the tickets step ran in this run or was replayed. */
const TicketsEventSchema = z.object({ ...STAMPED, type: z.literal('tickets'), tickets: z.array(TicketRefSchema) })

const TicketDoneEventSchema = z.object({ ...STAMPED, type: z.literal('ticket.done'), ticket: TicketId })

const EnvironmentEventSchema = z.object({
  ...STAMPED,
  type: z.literal('environment'),
  where: z.string(),
  action: z.enum(['create', 'start', 'restart', 'update', 'stop', 'wait', 'queue', 'unqueue']),
  error: z.string().optional(),
  /** How long the runner has waited on the environment's agent, in minutes, for a `wait`. */
  waited: z.number().optional(),
  ticket: TicketId.optional(),
  place: z.int().optional(),
  of: z.int().optional(),
})

/** What the orchestrator does in a working copy between sessions, in the working copy's turn. */
export const WorkKind = z.enum([
  'prepare',
  'checkpoint',
  'scope-check',
  'restore',
  'record',
  'push',
  'land',
  'release',
  'other',
])
export type WorkKind = z.infer<typeof WorkKind>

const WORK = {
  /** Shared by the piece of work's `work.queued`, `work.start` and `work.end`. */
  workId: WorkId,
  /** The working copy's name, as on `step.start`. */
  where: z.string(),
  ticket: TicketId.optional(),
  kind: WorkKind,
}

/** A piece of the orchestrator's work joined its working copy's queue. It carries the kind of work, never its script. */
const WorkQueuedEventSchema = z.object({ ...STAMPED, type: z.literal('work.queued'), ...WORK })

/** A piece of the orchestrator's work got its working copy's turn, and runs. */
const WorkStartEventSchema = z.object({ ...STAMPED, type: z.literal('work.start'), ...WORK })

/** A piece of the orchestrator's work returned, or, with `error`, threw. */
const WorkEndEventSchema = z.object({
  ...STAMPED,
  type: z.literal('work.end'),
  ...WORK,
  error: z.string().optional(),
  /** The work ran past its time limit. */
  timedOut: z.literal(true).optional(),
})

const StepStartEventSchema = z.object({
  ...STAMPED,
  type: z.literal('step.start'),
  where: z.string(),
  /** The attempt, as `<where>/<name>`, whose log and raw output the telemetry keeps. */
  attemptId: AttemptId,
  step: StepId,
  ticket: TicketId.optional(),
  attempt: z.int(),
  request: StepRequestJsonSchema,
  model: z.string().optional(),
  tier: ModelTier.optional(),
  supervisor: SupervisorKind,
  rejoined: z.literal(true).optional(),
})

const StepEndEventSchema = z.object({
  ...STAMPED,
  type: z.literal('step.end'),
  /** Absent when the run tells the crash itself, before any environment took the step. */
  where: z.string().optional(),
  step: StepId,
  ticket: TicketId.optional(),
  attempt: z.int(),
  request: StepRequestJsonSchema,
  outcome: StepOutcomeSchema.optional(),
  /** What the session handed off to the next steps, as its step's schema shaped it (IDR handoffs-and-review). */
  handoff: z.record(z.string(), z.unknown()).optional(),
  /** The session crashed: it produced no valid outcome. */
  error: z.string().optional(),
  /** What the attempt used: its duration, and the tokens, cost or AI credits its harness reported. */
  usage: UsageSchema.optional(),
  /** A command step's exit code. */
  exitCode: z.int().optional(),
  model: z.string().optional(),
  tier: ModelTier.optional(),
  effort: Effort.optional(),
})

/** A line of the trace `bernard run` could not write in full, such as a record line it failed to commit. */
const WarningEventSchema = z.object({ ...STAMPED, type: z.literal('warning'), message: z.string() })

/** A tracker issue moved to the status its event maps to, or, with `error`, failed to. */
const TrackerEventEntrySchema = z.object({
  ...STAMPED,
  type: z.literal('tracker'),
  trackerKey: z.string(),
  event: z.enum(TRACKER_EVENTS),
  status: z.string().optional(),
  error: z.string().optional(),
})

const TrackerCreateEntrySchema = z.object({
  ...STAMPED,
  type: z.literal('tracker.create'),
  ticket: TicketId,
  trackerKey: z.string().optional(),
  error: z.string().optional(),
})

// Read and written alike: no part of these lines depends on the pipeline.
const SHARED_EVENTS = [
  WarningEventSchema,
  TrackerEventEntrySchema,
  TrackerCreateEntrySchema,
  RunEndEventSchema,
  HumanEventSchema,
  TicketsEventSchema,
  TicketDoneEventSchema,
  EnvironmentEventSchema,
  WorkQueuedEventSchema,
  WorkStartEventSchema,
  WorkEndEventSchema,
] as const

const TraceEventSchema = z.discriminatedUnion('type', [
  ...SHARED_EVENTS,
  DecisionEventSchema,
  RunPipelineEventSchema,
  StateEventSchema,
  StepStartEventSchema,
  StepEndEventSchema,
])
export type TraceEvent = z.output<typeof TraceEventSchema>

// Warning: what reads a trace never depends on the schema of the recorded pipeline: a part of a line tied to it that
// no longer parses is missing, never the line or the run (ADR-0075). What a run writes stays TraceEventSchema.
const readPipeline = <Line extends { pipeline: unknown }>({ pipeline, ...line }: Line) => ({
  ...line,
  type: 'run.pipeline' as const,
  pipeline: PipelineSchema.safeParse(withDecisions(pipeline)).data,
  recorded: RecordedPipelineSchema.parse(pipeline),
})

// Warning: a run before decisions named their policy `openQuestions` (ADR-0081): a read takes it as `decisions`.
function withDecisions(pipeline: unknown): unknown {
  if (typeof pipeline !== 'object' || pipeline === null || !('openQuestions' in pipeline)) {
    return pipeline
  }
  const { openQuestions, ...rest } = pipeline
  return { ...rest, decisions: openQuestions }
}

const PastRunPipelineEventSchema = RunPipelineEventSchema.extend({ pipeline: z.unknown() }).transform(readPipeline)

// Warning: the name v0.1.0 and v0.1.1 gave the line that opens a run with its pipeline.
const PastRunStartEventSchema = RunPipelineEventSchema.extend({
  type: z.literal('run.start'),
  pipeline: z.unknown(),
}).transform(readPipeline)

const PastTraceEventSchema = z.discriminatedUnion('type', [
  ...SHARED_EVENTS,
  PastRunPipelineEventSchema,
  PastRunStartEventSchema,
  DecisionEventSchema.extend({ decision: PastDecisionSchema }),
  StateEventSchema.extend({ view: ActorViewSchema.optional().catch(undefined) }),
  StepStartEventSchema.extend({
    request: StepRequestJsonSchema.optional().catch(undefined),
    supervisor: SupervisorKind.optional().catch(undefined),
  }),
  StepEndEventSchema.extend({
    request: StepRequestJsonSchema.optional().catch(undefined),
    outcome: PastStepOutcomeSchema.optional(),
  }),
])
export type PastTraceEvent = z.output<typeof PastTraceEventSchema>

export function parseTraceLine(line: string): PastTraceEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const parsed = PastTraceEventSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
