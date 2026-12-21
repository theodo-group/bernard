import { type Span, SpanStatusCode, type Tracer } from '@opentelemetry/api'
import { openSpan } from './owner-spans.ts'
import { attributesOf } from './span-attributes.ts'
import type { TraceEvent } from './trace.ts'
import { workAttribution } from './work-attribution.ts'

type WorkEvent = Extract<TraceEvent, { type: 'work.queued' | 'work.start' | 'work.end' }>

interface Piece {
  event: WorkEvent
  queuedAt: Date
  startedAt?: Date
  ended?: { at: Date; event: Extract<WorkEvent, { type: 'work.end' }> }
  interrupted?: true
  parent?: Span
}

export interface WorkSpans {
  feed: (event: WorkEvent, at: Date) => void
  attemptStarted: (attempt: { ticket: string | undefined; attempt: Span }) => void
  attemptEnded: (attempt: { ticket: string | undefined; attempt: Span }) => void
  moved: (ticket: string | undefined) => void
  finish: (at: Date) => void
}

/**
 * The orchestrator's work, as spans: a piece of work is a child of the attempt `workAttribution` gives it, and of the
 * run otherwise. A span is made once its piece ended and its parent is known, so it starts when the piece joined the
 * queue.
 */
export function workSpans(tracer: Tracer, { root }: { root: Span }): WorkSpans {
  const pieces = new Map<string, Piece>()
  const attribution = workAttribution<Span>()

  const emit = (piece: Piece) => {
    if (piece.parent === undefined || piece.ended === undefined) {
      return
    }
    const { event, at } = piece.ended
    const span = openSpan(`work ${event.kind}`, {
      tracer,
      parent: piece.parent,
      at: piece.queuedAt,
      attributes: attributesOfWork(event, (piece.startedAt ?? at).getTime() - piece.queuedAt.getTime()),
    })
    if (piece.startedAt !== undefined) {
      span.addEvent('start', {}, piece.startedAt)
    }
    if (event.error !== undefined) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: failureOf(piece) })
    }
    span.end(at)
    pieces.delete(event.workId)
  }

  const adopt = (piece: Piece | undefined, parent: Span) => {
    if (piece !== undefined) {
      piece.parent = parent
      emit(piece)
    }
  }

  const queued = (event: WorkEvent, at: Date) => {
    const piece: Piece = { event, queuedAt: at }
    pieces.set(event.workId, piece)
    const around = attribution.queued(event)
    if (around !== 'waiting') {
      adopt(piece, around?.attempt ?? root)
    }
  }

  return {
    feed: (event, at) => {
      if (event.type === 'work.queued') {
        queued(event, at)
        return
      }
      const piece = pieces.get(event.workId)
      if (piece === undefined) {
        return
      }
      if (event.type === 'work.start') {
        piece.startedAt = at
        return
      }
      piece.ended = { at, event }
      emit(piece)
    },
    attemptStarted: (started) => {
      for (const id of attribution.attemptStarted(started)) {
        adopt(pieces.get(id), started.attempt)
      }
    },
    attemptEnded: attribution.attemptEnded,
    moved: attribution.moved,
    finish: (at) => {
      for (const piece of pieces.values()) {
        piece.parent ??= root
        if (piece.ended === undefined) {
          piece.ended = { at, event: { ...piece.event, type: 'work.end', error: 'interrupted' } }
          piece.interrupted = true
        }
        emit(piece)
      }
    },
  }
}

const attributesOfWork = (event: Extract<WorkEvent, { type: 'work.end' }>, queuedMs: number) =>
  attributesOf({
    'bernard.work.kind': event.kind,
    'bernard.work.id': event.workId,
    'bernard.environment': event.where,
    'bernard.ticket': event.ticket,
    'bernard.work.queued_ms': queuedMs,
    'bernard.error': event.error === undefined ? undefined : true,
    'bernard.work.timed_out': event.timedOut,
  })

const failureOf = (piece: Piece) =>
  piece.interrupted ? 'interrupted' : piece.ended?.event.timedOut ? 'timed out' : 'failed'
