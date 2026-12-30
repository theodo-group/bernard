import type { Launch } from '#viewer/shared/actions.ts'

const QUEUED_AT = '2026-11-04T10:02:00.000Z'

const ticketOf = (id: string, title: string) => ({ id, title, dependsOn: [], graph: 'ticket' })

const stateEvent = (actor: string, view: Record<string, unknown>) => ({
  at: QUEUED_AT,
  type: 'state',
  actor,
  paths: view.step,
  view,
})

export const QUEUED_EVENTS = [
  {
    at: QUEUED_AT,
    type: 'tickets',
    tickets: [ticketOf('01', 'Send the export by mail'), ticketOf('02', 'Export the payslips')],
  },
  stateEvent('ticket-01', { state: 'queued', step: 'implement', attempt: 1, crashes: 0, place: 1 }),
  stateEvent('ticket-02', { state: 'running', step: 'implement', attempt: 1, crashes: 0 }),
]

export const QUEUED_LAUNCH: Launch = {
  id: 'queued',
  command: 'run',
  feature: 'leave-requests',
  state: 'queued',
  at: { checking: '2026-11-04T10:00:00.000Z', queued: '2026-11-04T10:00:03.000Z' },
  place: { place: 2, of: 3 },
  log: [],
}
