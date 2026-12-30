// A run's trace, as `bernard run` writes it to the telemetry port, one event per line, and the viewer reads it
// (IDR telemetry-and-viewer). The writer and the reader share these types, derived from its schema.
import type { PastTraceEvent, TraceEvent } from '@bernard/contracts/record/trace'

export type { PastTraceEvent, TraceEvent }

/** A trace event as `bernard run` hands it to the trace, which dates it. */
export type TraceEntry = TraceEvent extends infer E ? (E extends TraceEvent ? Omit<E, 'at'> : never) : never
