// A run's trace, as OpenTelemetry spans (ADR-0048): one span tree per run, built live from the lines `bernard run`
// appends. Times are the lines' own `at`, so a recorded trace keeps its real durations. Attributes come from names, ids
// and outcomes only, never from a prompt, a handoff, an output or a crash's message (ADR-0042).

import type { RunIdentity } from '@bernard/contracts/run-identity'
import { type Span, SpanStatusCode, type Tracer } from '@opentelemetry/api'
import {
  type EndReason,
  endOpen,
  endOwner,
  endSteps,
  innermost,
  type Owner,
  openSpan,
  stepOf,
} from '#telemetry/owner-spans.ts'
import { attributesOf, OPEN, skillOf, ticketOfActor } from '#telemetry/span-attributes.ts'
import type { TraceEvent } from '#telemetry/trace.ts'
import { parseLine } from '#telemetry/trace-line.ts'
import { trackerEvents } from '#telemetry/tracker-events.ts'
import { workSpans } from '#telemetry/work-spans.ts'

type TicketRef = Extract<TraceEvent, { type: 'tickets' }>['tickets'][number]

export interface SpanBuilder {
  /** Takes one line of the run's trace. A line that is not JSON, or whose type is unknown, is skipped. */
  feed: (line: string) => void
  /** Ends every span still open, as errors, at the time of the last line. */
  end: (reason: EndReason) => void
}

const DECISIONS = ['gate.approved', 'gate.changesRequested', 'pr.merged', 'step.completed']

/** The span builder of one run, `run` being the id its telemetry gave it. Its root and feature spans open with it. */
export function spanBuilder(tracer: Tracer, { run, identity }: { run: string; identity: RunIdentity }): SpanBuilder {
  let harness: string | undefined
  const tickets = new Map<string, Owner>()
  const done = new Set<string>()
  const refs = new Map<string, TicketRef>()

  const startedAt = new Date(identity.startedAt)
  let lastAt = startedAt
  let root: Span | undefined = openSpan(`run ${identity.feature}`, {
    tracer,
    parent: undefined,
    at: startedAt,
    attributes: attributesOf({
      'bernard.feature': identity.feature,
      'bernard.command': identity.command,
      'bernard.run': run,
    }),
  })
  const work = workSpans(tracer, { root })
  let feature: Owner | undefined = {
    span: openSpan(`feature ${identity.feature}`, {
      tracer,
      parent: root,
      at: startedAt,
      attributes: { 'bernard.feature': identity.feature },
    }),
    steps: new Map(),
  }

  const ownerOf = (ticket: string | undefined, at: Date): Owner | undefined => {
    if (ticket === undefined) {
      return feature
    }
    if (done.has(ticket)) {
      return undefined
    }
    let owner = tickets.get(ticket)
    if (owner === undefined && feature !== undefined) {
      const ref = refs.get(ticket)
      owner = {
        span: openSpan(`ticket ${ticket}`, {
          tracer,
          parent: feature.span,
          at,
          attributes: attributesOf({
            'bernard.ticket': ticket,
            'bernard.tracker_key': ref?.trackerKey,
            'bernard.graph': ref?.graph,
            [OPEN]: true,
          }),
        }),
        steps: new Map(),
      }
      tickets.set(ticket, owner)
    }
    return owner
  }

  const finish = (at: Date, status: 'done' | 'stalled' | EndReason) => {
    if (root === undefined || feature === undefined) {
      return
    }
    const error = status === 'interrupted' || status === 'failed' ? status : undefined
    work.finish(at)
    for (const owner of tickets.values()) {
      endOwner(owner, { at, error })
    }
    tickets.clear()
    endSteps(feature, { at, error })
    root.setAttribute('bernard.status', status)
    if (status !== 'done') {
      root.setStatus({ code: SpanStatusCode.ERROR, message: status })
    }
    if (error !== undefined) {
      feature.span.setStatus({ code: SpanStatusCode.ERROR, message: error })
    }
    feature.span.end(at)
    root.end(at)
    root = undefined
    feature = undefined
  }

  const handle = (event: TraceEvent, at: Date) => {
    if (event.type === 'run.pipeline') {
      harness = event.harness
      root?.setAttributes(attributesOf({ 'bernard.pipeline': event.pipelineName, 'bernard.harness': event.harness }))
      return
    }
    if (root !== undefined && feature !== undefined) {
      inRun(event, { at, feature })
    }
  }

  const onTicketDone = (event: Extract<TraceEvent, { type: 'ticket.done' }>, { at }: { at: Date }) => {
    const owner = tickets.get(event.ticket)
    if (owner !== undefined) {
      endOwner(owner, { at })
      tickets.delete(event.ticket)
    }
    done.add(event.ticket)
  }

  const onStepStart = (event: Extract<TraceEvent, { type: 'step.start' }>, { at }: { at: Date }) => {
    const owner = ownerOf(event.ticket, at)
    if (owner === undefined) {
      return
    }
    const step = stepOf(owner, { tracer, id: event.step, at, lane: event.request.laneOf !== undefined })
    step.attempts += 1
    step.span.setAttributes(
      attributesOf({ 'bernard.skill': skillOf(event.request), 'bernard.attempts': step.attempts }),
    )
    const attempt = openSpan(`attempt ${event.attempt}`, {
      tracer,
      parent: step.span,
      at,
      attributes: attributesOf({
        'bernard.attempt': event.attempt,
        'bernard.step': event.step,
        'bernard.skill': skillOf(event.request),
        'bernard.step.kind': skillOf(event.request) === undefined ? 'command' : undefined,
        'bernard.step.lane_of': event.request.laneOf,
        'bernard.harness': skillOf(event.request) === undefined ? undefined : harness,
        'bernard.attempt.id': event.attemptId,
        [OPEN]: true,
      }),
    })
    step.open.set(event.attempt, attempt)
    work.attemptStarted({ ticket: event.ticket, attempt })
  }

  const onStepEnd = (
    event: Extract<TraceEvent, { type: 'step.end' }>,
    { at, feature }: { at: Date; feature: Owner },
  ) => {
    const step = (event.ticket === undefined ? feature : tickets.get(event.ticket))?.steps.get(event.step)
    const attempt = step?.open.get(event.attempt)
    if (step === undefined || attempt === undefined) {
      return
    }
    const crashed = event.error !== undefined
    const outcome = crashed ? 'crashed' : event.outcome?.result
    const failureClass = event.outcome?.failureClass
    const attributes = attributesOf({
      'bernard.outcome': outcome,
      'bernard.failure_class': failureClass,
      'bernard.command.exit_code': event.exitCode,
    })
    attempt.setAttributes({ ...attributes, ...(crashed && { 'bernard.error': true }) })
    step.span.setAttributes(attributes)
    if (outcome !== 'passed' && outcome !== undefined) {
      attempt.setStatus({ code: SpanStatusCode.ERROR, message: outcome })
    }
    endOpen(attempt, { at })
    work.attemptEnded({ ticket: event.ticket, attempt })
    step.open.delete(event.attempt)
    step.endAt = at
  }

  const onHuman = (event: Extract<TraceEvent, { type: 'human' }>, { at }: { at: Date }) => {
    const owner = ownerOf(event.ticket, at)
    if (owner === undefined) {
      return
    }
    if (event.step === undefined || !DECISIONS.includes(event.event)) {
      owner.span.setAttribute('bernard.human_event', event.event)
    } else {
      stepOf(owner, { tracer, id: event.step, at }).span.setAttribute('bernard.gate.decision', 'human')
    }
    innermost(owner).addEvent('human', { 'bernard.human_event': event.event }, at)
  }

  const onDecision = (event: Extract<TraceEvent, { type: 'decision' }>, { at }: { at: Date }) => {
    const owner = ownerOf(event.decision.ticket ?? ticketOfActor(event.actor), at)
    if (owner !== undefined) {
      stepOf(owner, { tracer, id: event.decision.step, at }).span.setAttributes({
        'bernard.gate.decision': 'autonomous',
        'bernard.gate.decision.kind': event.decision.kind,
      })
    }
  }

  const { onTracker, onTrackerCreate } = trackerEvents({ tickets, refs })

  const inRun = (
    event: Exclude<TraceEvent, { type: 'run.pipeline' }>,
    { at, feature }: { at: Date; feature: Owner },
  ) => {
    switch (event.type) {
      case 'run.end':
        finish(at, event.status)
        return
      case 'tickets':
        for (const ref of event.tickets) {
          refs.set(ref.id, ref)
        }
        return
      case 'ticket.done':
        onTicketDone(event, { at })
        return
      case 'step.start':
        onStepStart(event, { at })
        return
      case 'step.end':
        onStepEnd(event, { at, feature })
        return
      case 'decision':
        onDecision(event, { at })
        return
      case 'human':
        onHuman(event, { at })
        return
      case 'state': {
        work.moved(ticketOfActor(event.actor))
        const owner = ownerOf(ticketOfActor(event.actor), at)
        if (owner !== undefined) {
          innermost(owner).addEvent('state', { actor: event.actor, paths: event.paths }, at)
        }
        return
      }
      case 'tracker':
        onTracker(event, { at, feature })
        return
      case 'tracker.create':
        onTrackerCreate(event, { at, feature })
        return
      case 'environment':
        innermost(feature).addEvent(
          'environment',
          attributesOf({
            'bernard.environment': event.where,
            'bernard.environment.action': event.action,
            'bernard.error': event.error === undefined ? undefined : true,
          }),
          at,
        )
        return
      case 'warning':
        innermost(feature).addEvent('warning', {}, at)
        return
      case 'work.queued':
      case 'work.start':
      case 'work.end':
        work.feed(event, at)
        return
      default:
        return
    }
  }

  return {
    feed: (line) => {
      const parsed = parseLine(line)
      if (parsed === undefined) {
        return
      }
      if (parsed.at > lastAt) {
        lastAt = parsed.at
      }
      handle(parsed.event, parsed.at)
    },
    end: (reason) => finish(lastAt, reason),
  }
}
