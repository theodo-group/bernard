import { TicketId, WorkId } from '@bernard/contracts/ids'
import type { TraceEvent, WorkKind } from '@bernard/contracts/record/trace'

type WorkEvent = Extract<TraceEvent, { type: 'work.queued' | 'work.start' | 'work.end' }>

export interface WorkOverride {
  workId?: string
  where?: string
  ticket?: string | undefined
  kind?: WorkKind
  queuedAt?: string
  startedAt?: string
  endedAt?: string
  error?: string
  timedOut?: true
}

const pieceOf = (override: WorkOverride) => {
  const { workId = 'invoices-01/1-push', where = 'invoices-01', kind = 'push' } = override
  const ticket = 'ticket' in override ? override.ticket : '01'
  return { workId: WorkId.parse(workId), where, kind, ...(ticket !== undefined && { ticket: TicketId.parse(ticket) }) }
}

export function aStartedWork(override: WorkOverride = {}): WorkEvent[] {
  const piece = pieceOf(override)
  return [
    { at: override.queuedAt ?? '2026-11-01T10:00:02.000Z', type: 'work.queued', ...piece },
    { at: override.startedAt ?? '2026-11-01T10:00:03.000Z', type: 'work.start', ...piece },
  ]
}

export function aFinishedWork(override: WorkOverride = {}): WorkEvent[] {
  return [
    ...aStartedWork(override),
    {
      at: override.endedAt ?? '2026-11-01T10:00:05.000Z',
      type: 'work.end',
      ...pieceOf(override),
      ...(override.error !== undefined && { error: override.error }),
      ...(override.timedOut !== undefined && { timedOut: override.timedOut }),
    },
  ]
}
