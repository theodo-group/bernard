import { type ActorView, standing } from '@bernard/orchestrator/status/standing'

/** Whether an actor's active paths are in `step`: `code-review.running` is in `code-review`. */
export const isIn = (paths: string[], step: string) => paths.some((p) => p === step || p.startsWith(`${step}.`))

export type LaneTone = 'running' | 'left' | 'failed' | 'blocked' | 'waiting'

export type TicketStanding = { tone: LaneTone; step: string; waitingOn?: 'answers' | 'human' | undefined }

/** Where a ticket stands, read from its standing: running a step, left by a stopped run, parked, or waiting on a human. Undefined for an actor with no step: done, not started, tracking. */
export function laneOf(view: ActorView): TicketStanding | undefined {
  switch (view.state) {
    case 'running':
    case 'queued':
      return { tone: 'running', step: view.step }
    case 'left':
      return { tone: 'left', step: view.step }
    case 'waiting':
      if (view.on === 'answers') {
        return { tone: 'waiting', step: view.step, waitingOn: 'answers' }
      }
      if (view.on === 'retry') {
        return view.reason === undefined ? { tone: 'failed', step: view.step } : { tone: 'blocked', step: view.step }
      }
      return { tone: 'waiting', step: view.step, waitingOn: 'human' }
    case 'done':
    case 'not started':
    case 'tracking':
      return undefined
  }
}

export const ticketLane = (view: ActorView | undefined, { driven }: { driven: boolean }) =>
  laneOf(standing(view ?? { state: 'tracking' }, { driven }))
