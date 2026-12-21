import { SpanStatusCode } from '@opentelemetry/api'
import type { ReadableSpan, SpanExporter, SpanProcessor } from '@opentelemetry/sdk-trace'
import { OPEN } from './span-attributes.ts'

/**
 * A span processor that also exports each ticket and attempt span the moment it opens, with no end time, and again
 * when it ends, with the same span ID. OTLP carries a span only once it ends: without this, a ticket in flight would
 * be invisible.
 */
export function exportOpenSpans(exporter: SpanExporter, inner: SpanProcessor): SpanProcessor {
  return {
    onStart: (span, context) => {
      inner.onStart(span, context)
      if (span.attributes[OPEN] === true) {
        exporter.export([snapshotOf(span)], () => {})
      }
    },
    onEnd: (span) => inner.onEnd(span),
    forceFlush: () => inner.forceFlush(),
    shutdown: () => inner.shutdown(),
  }
}

/** The span as it is now, which the span itself will not be once it ends. */
const snapshotOf = (span: ReadableSpan): ReadableSpan => ({
  name: span.name,
  kind: span.kind,
  spanContext: () => span.spanContext(),
  ...(span.parentSpanContext !== undefined && { parentSpanContext: span.parentSpanContext }),
  startTime: span.startTime,
  endTime: [0, 0],
  status: { code: SpanStatusCode.UNSET },
  attributes: { ...span.attributes },
  links: [],
  events: [],
  duration: [0, 0],
  ended: false,
  resource: span.resource,
  instrumentationScope: span.instrumentationScope,
  droppedAttributesCount: 0,
  droppedEventsCount: 0,
  droppedLinksCount: 0,
})
