import type { TicketId } from '@bernard/contracts/ids'
import type { FeatureView } from '@bernard/orchestrator/status/feature-view'
import { id } from '#testing/ids.ts'

type TicketView = FeatureView['tickets'][number]
type Identity = { ticket?: TicketId; trackerKey?: string }

export function aRunningTicket(override: Identity = {}): TicketView {
  return {
    ticket: id.FIRST_TICKET,
    state: 'running',
    step: id.defaultStep('implement'),
    attempt: 1,
    crashes: 0,
    ...override,
  }
}

export function aBlockedTicket(override: Identity = {}): TicketView {
  return {
    ticket: id.FIRST_TICKET,
    state: 'waiting',
    step: id.defaultStep('validate'),
    on: 'retry',
    reason: 'wait for the API',
    ...override,
  }
}
