import { type Attributes, ROOT_CONTEXT, type Span, SpanStatusCode, type Tracer, trace } from '@opentelemetry/api'
import { OPEN } from './span-attributes.ts'

export type EndReason = 'interrupted' | 'failed'

/** A feature's or a ticket's span, the steps it is in, and their open attempts: several while the lanes of a parallel step run. */
export interface ActorSpan {
  span: Span
  steps: Map<string, StepSpan>
}

export interface StepSpan {
  id: string
  span: Span
  attempts: number
  lane: boolean
  /** The end of the last attempt, or the time the step was named by a gate that runs no skill. */
  endAt: Date
  open: Map<number, Span>
}

export const openSpan = (
  name: string,
  { tracer, parent, at, attributes }: { tracer: Tracer; parent: Span | undefined; at: Date; attributes: Attributes },
) =>
  tracer.startSpan(
    name,
    { startTime: at, attributes },
    parent === undefined ? ROOT_CONTEXT : trace.setSpan(ROOT_CONTEXT, parent),
  )

export const endOpen = (span: Span, { at, error }: { at: Date; error?: EndReason | undefined }) => {
  span.setAttribute(OPEN, false)
  if (error !== undefined) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: error })
  }
  span.end(at)
}

const closeStep = (step: StepSpan, { at: closeAt, error }: { at: Date; error?: EndReason | undefined }) => {
  for (const attempt of step.open.values()) {
    endOpen(attempt, { at: closeAt, error })
  }
  if (step.open.size > 0) {
    step.endAt = closeAt
  }
  if (error !== undefined) {
    step.span.setStatus({ code: SpanStatusCode.ERROR, message: error })
  }
  step.span.end(step.endAt)
}

export const endSteps = (actor: ActorSpan, options: { at: Date; error?: EndReason | undefined }) => {
  for (const step of actor.steps.values()) {
    closeStep(step, options)
  }
  actor.steps.clear()
}

export const endActor = (actor: ActorSpan, { at, error }: { at: Date; error?: EndReason | undefined }) => {
  endSteps(actor, { at, error })
  endOpen(actor.span, { at, error })
}

export const innermost = (actor: ActorSpan): Span => {
  const step = [...actor.steps.values()].at(-1)
  return [...(step?.open.values() ?? [])].at(-1) ?? step?.span ?? actor.span
}

// Unusual pattern: the lanes of a parallel step run at once, so a lane's step span stays open next to its siblings'. Any other
// step closes every step before it.
export const stepOf = (
  actor: ActorSpan,
  { tracer, id, at, lane = false }: { tracer: Tracer; id: string; at: Date; lane?: boolean },
): StepSpan => {
  const open = actor.steps.get(id)
  if (open !== undefined) {
    return open
  }
  for (const [other, step] of actor.steps) {
    if (!lane || !step.lane) {
      closeStep(step, { at })
      actor.steps.delete(other)
    }
  }
  const step: StepSpan = {
    id,
    span: openSpan(`step ${id}`, { tracer, parent: actor.span, at, attributes: { 'bernard.step': id } }),
    attempts: 0,
    lane,
    endAt: at,
    open: new Map(),
  }
  actor.steps.set(id, step)
  return step
}
