import type { WorkKind } from '@bernard/contracts/record/trace'

type WorkSide = 'before' | 'after'

export interface WorkAround<Attempt> {
  attempt: Attempt
  side: WorkSide
}

interface QueuedWork {
  workId: string
  ticket?: string | undefined
  kind: WorkKind
}

interface ActorWork<Attempt> {
  open?: Attempt | undefined
  last?: Attempt | undefined
  waiting?: string[] | undefined
}

export interface WorkAttribution<Attempt> {
  /** Where a piece of work belongs as it joins the queue: an attempt, the next attempt of its actor, or the run. */
  queued: (work: QueuedWork) => WorkAround<Attempt> | 'waiting' | undefined
  /** The attempt opens: the work waiting for it is its before, returned by id. */
  attemptStarted: (attempt: { ticket: string | undefined; attempt: Attempt }) => string[]
  attemptEnded: (attempt: { ticket: string | undefined; attempt: Attempt }) => void
  /** The actor enters a state: the work queued from then on is no longer after its last attempt. */
  moved: (ticket: string | undefined) => void
}

/**
 * The trace names no attempt on a piece of work (IDR telemetry-and-viewer): it is attributed by its actor, the ticket it carries or
 * the feature, and when it joined the queue. During a session and after it, it is the attempt's after, until the
 * actor's next `prepare`, its next state or its next attempt. From that `prepare` on, it waits to be the before of the
 * actor's next attempt. A ticket's landing, a release, and the rest are the run's.
 */
export function workAttribution<Attempt>(): WorkAttribution<Attempt> {
  const actors = new Map<string | undefined, ActorWork<Attempt>>()

  const actorOf = (ticket: string | undefined) => {
    let actor = actors.get(ticket)
    if (actor === undefined) {
      actor = {}
      actors.set(ticket, actor)
    }
    return actor
  }

  const queued = (work: QueuedWork): WorkAround<Attempt> | 'waiting' | undefined => {
    if (work.kind === 'land' || work.kind === 'release') {
      return undefined
    }
    const actor = actorOf(work.ticket)
    if (actor.open !== undefined) {
      return { attempt: actor.open, side: 'after' }
    }
    if (work.kind === 'prepare') {
      actor.last = undefined
      actor.waiting ??= []
    }
    if (actor.last !== undefined) {
      return { attempt: actor.last, side: 'after' }
    }
    if (actor.waiting === undefined) {
      return undefined
    }
    actor.waiting.push(work.workId)
    return 'waiting'
  }

  return {
    queued,
    attemptStarted: ({ ticket, attempt }) => {
      const actor = actorOf(ticket)
      const before = actor.waiting ?? []
      Object.assign(actor, { open: attempt, last: undefined, waiting: undefined })
      return before
    },
    attemptEnded: ({ ticket, attempt }) => {
      const actor = actorOf(ticket)
      if (actor.open === attempt) {
        Object.assign(actor, { open: undefined, last: attempt })
      }
    },
    moved: (ticket) => {
      actorOf(ticket).last = undefined
    },
  }
}
