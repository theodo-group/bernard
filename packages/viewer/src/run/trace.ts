import type { PastTraceEvent as TraceEvent } from '@bernard/telemetry/trace'

// The trace's events and what they carry, by name, derived from the one contract `bernard run` writes against.

export type { TraceEvent }

type Of<Type extends TraceEvent['type']> = Extract<TraceEvent, { type: Type }>

export type RunPipelineEvent = Of<'run.pipeline'>
export type RunEndEvent = Of<'run.end'>
export type DecisionEvent = Of<'decision'>
export type HumanEvent = Of<'human'>
export type EnvironmentEvent = Of<'environment'>
type StepStartEvent = Of<'step.start'>
export type StepEndEvent = Of<'step.end'>
export type WorkEvent = Of<'work.queued' | 'work.start' | 'work.end'>

export type Pipeline = NonNullable<RunPipelineEvent['pipeline']>
export type StepOutcome = NonNullable<StepEndEvent['outcome']>
export type StepResult = StepOutcome['result']
export type TicketRef = NonNullable<StepOutcome['tickets']>[number]
export type Usage = NonNullable<StepEndEvent['usage']>
export type Failure = NonNullable<NonNullable<StepStartEvent['request']>['failures']>[number]
