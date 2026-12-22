import type { Attributes, AttributeValue } from '@opentelemetry/api'
import type { TraceEvent } from './trace.ts'

type TraceRequest = Extract<TraceEvent, { type: 'step.start' }>['request']

export const isAgentRequest = (request: TraceRequest) => 'handoff' in request

/** Set on a ticket's or an attempt's span while it is open, so a backend shows a ticket in flight. */
export const OPEN = 'bernard.open'

export const attributesOf = (values: Record<string, AttributeValue | undefined>): Attributes =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))

export const ticketOfActor = (actor: string) =>
  actor.startsWith('ticket-') ? actor.slice('ticket-'.length) : undefined
