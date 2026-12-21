import { z } from 'zod'
import { Duration } from './duration.ts'
import { DeclaredStepId, HandoffName, KebabCase, SkillName, StepId } from './ids.ts'

export const GatePolicy = z.enum(['block', 'decide-and-log'])
export type GatePolicy = z.infer<typeof GatePolicy>

export const ModelTier = z.enum(['fast', 'balanced', 'deep'])
export type ModelTier = z.infer<typeof ModelTier>

export const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max'])
export type Effort = z.infer<typeof Effort>

export const DONE = 'DONE'
export const BLOCK = 'BLOCK'
export const DELIVER = 'DELIVER'

export const TICKETS_STEP = StepId.parse('tickets')

export const StateName = z.union([StepId, z.literal(BLOCK)])
export type StateName = z.infer<typeof StateName>

const Next = z.union([DeclaredStepId, z.literal(DONE), z.literal(DELIVER)])
export type Next = z.output<typeof Next>

const Target = z.union([Next, z.literal(BLOCK)])
export type Target = z.output<typeof Target>

const Command = z.string().min(1)

const ScriptName = z
  .string()
  .min(1)
  .refine((name) => !name.includes('/') && !name.includes('..'), 'a file name of .factory/scripts/, without a path')

const RouteFields = {
  onPass: Next.optional(),
  onFail: z.union([DeclaredStepId, z.record(KebabCase, DeclaredStepId)]).optional(),
  onExhausted: Target.default(BLOCK),
  maxFailures: z.int().min(0).optional(),
}

const RunStepSchema = z.strictObject({
  skill: SkillName.optional(),
  ...RouteFields,
  model: ModelTier.optional(),
  effort: Effort.optional(),
  handoff: HandoffName.optional(),
})

const CommandStepSchema = z.union([
  z.strictObject({ command: Command, ...RouteFields, timeout: Duration.optional() }),
  z.strictObject({ script: ScriptName, ...RouteFields, timeout: Duration.optional() }),
])

const GateStepSchema = z.strictObject({
  gate: z.literal(true),
  onPass: Next,
  onChanges: DeclaredStepId.optional(),
  policy: GatePolicy.default('block'),
})

const CallStepSchema = z.strictObject({
  segment: KebabCase,
  exits: z.record(KebabCase, Target),
})

const ParallelStepSchema = z.strictObject({
  parallel: z.array(DeclaredStepId).min(2),
  ...RouteFields,
  onPass: Next,
})
export type ParallelStep = z.output<typeof ParallelStepSchema>

const InteractiveStepSchema = z.strictObject({
  interactive: z.literal(true),
  skill: SkillName.optional(),
  ...RouteFields,
  model: ModelTier.optional(),
  effort: Effort.optional(),
  handoff: HandoffName.optional(),
})
type InteractiveStep = z.output<typeof InteractiveStepSchema>

export const SegmentStepSchema = z.union([GateStepSchema, RunStepSchema, CommandStepSchema])
export type SegmentStep = z.output<typeof SegmentStepSchema>

export type DeliveryStep = SegmentStep | ParallelStep | InteractiveStep

export const GraphStepSchema = z.union([
  GateStepSchema,
  RunStepSchema,
  CommandStepSchema,
  CallStepSchema,
  ParallelStepSchema,
])
export type GraphStep = z.output<typeof GraphStepSchema>
export type CallStep = z.output<typeof CallStepSchema>

// Warning: the refusals sit on the union, not on the interactive schema: a refinement of one option of a union
// reports no path, since the other options fail on the unrecognized `interactive` key.
const INTERACTIVE_REFUSALS = [
  ['model', 'takes no model'],
  ['effort', 'takes no effort'],
  ['handoff', 'hands off nothing to check'],
] as const

export const UpstreamStepSchema = z.union([GraphStepSchema, InteractiveStepSchema]).superRefine((step, ctx) => {
  if (!isInteractive(step)) {
    return
  }
  for (const [field, refusal] of INTERACTIVE_REFUSALS) {
    if (step[field] !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `an interactive step runs in the human's own harness: it ${refusal}`,
        path: [field],
      })
    }
  }
})
export type UpstreamStep = z.output<typeof UpstreamStepSchema>

export const isGate = <S extends object>(step: S): step is Extract<S, { gate: true }> => 'gate' in step
export const isCommand = <S extends object>(step: S): step is Extract<S, { command: string } | { script: string }> =>
  'command' in step || 'script' in step
export const isParallel = <S extends object>(step: S): step is Extract<S, { parallel: string[] }> => 'parallel' in step
export const isInteractive = <S extends object>(step: S): step is Extract<S, { interactive: true }> =>
  'interactive' in step
export const isCall = <S extends object>(step: S): step is Extract<S, { segment: string }> => 'segment' in step

export type StepKind = 'ai' | 'command' | 'human'

export function stepKind(step: object): StepKind {
  if (isCommand(step)) {
    return 'command'
  }
  return isGate(step) || isInteractive(step) ? 'human' : 'ai'
}

export function handoffOf(name: string, step: { handoff?: HandoffName | undefined }): HandoffName {
  return step.handoff ?? HandoffName.parse(name)
}

export function passTarget(name: string, step: DeliveryStep): Next {
  if (step.onPass === undefined) {
    throw new Error(`"${name}" has no onPass: it is a lane of a parallel step`)
  }
  return step.onPass
}

export function failureRoutes(name: StepId, step: DeliveryStep): Record<string, StepId> {
  if (isGate(step)) {
    return {}
  }
  if (step.onFail === undefined) {
    return { default: name }
  }
  if (typeof step.onFail === 'string') {
    return { default: step.onFail }
  }
  return { default: name, ...step.onFail }
}

export function edgesOf(step: DeliveryStep): { field: string[]; target: Target }[] {
  if (isGate(step)) {
    return [
      { field: ['onPass'], target: step.onPass },
      ...(step.onChanges === undefined ? [] : [{ field: ['onChanges'], target: step.onChanges }]),
    ]
  }
  const onFail =
    typeof step.onFail === 'string'
      ? [{ field: ['onFail'], target: step.onFail }]
      : Object.entries(step.onFail ?? {}).map(([failureClass, target]) => ({ field: ['onFail', failureClass], target }))
  const onPass = step.onPass === undefined ? [] : [{ field: ['onPass'], target: step.onPass }]
  return [...onPass, ...onFail, { field: ['onExhausted'], target: step.onExhausted }]
}

export function routesOf(step: GraphStep | UpstreamStep): { field: string[]; target: string }[] {
  return isCall(step)
    ? Object.entries(step.exits).map(([exit, target]) => ({ field: ['exits', exit], target }))
    : edgesOf(step)
}
