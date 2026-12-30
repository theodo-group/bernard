import type { AttemptId } from '@bernard/contracts/ids'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import type { RunEndEvent, StepEndEvent, TicketRef, TraceEvent } from '#viewer/src/run/trace.ts'

export interface ToastContent {
  tone: 'success' | 'warning' | 'danger'
  title: string
  description?: string | undefined
  timeout?: number
  open?: { label: string; attempt: AttemptId }
}

/** The toast of a done run: its tickets delivered, or a feature its upstream ended with no ticket. */
function doneToast(tickets: TicketRef[]): { title: string; description: string } {
  return tickets.length === 0
    ? { title: i18n.t('notify.done.finished'), description: i18n.t('notify.done.noTicket') }
    : { title: i18n.t('notify.done.delivered'), description: i18n.t('notify.done.pullRequests') }
}

const who = (event: StepEndEvent) => (event.ticket ? i18n.t('notify.ticket', { ticket: event.ticket }) : 'feature')

function stepEndToast(event: StepEndEvent): Omit<ToastContent, 'open'> | undefined {
  const step = { who: who(event), step: event.step, attempt: event.attempt }
  if (event.error !== undefined) {
    return { tone: 'danger', title: i18n.t('notify.step.crashed', step), description: event.error.slice(0, 200) }
  }
  if (event.outcome?.result === 'failed') {
    return { tone: 'warning', title: i18n.t('notify.step.failed', step), description: event.outcome.failureClass }
  }
  if (event.outcome?.result === 'blocked') {
    return {
      tone: 'danger',
      title: i18n.t('notify.step.blocked', step),
      description: event.outcome.error?.slice(0, 200),
    }
  }
  return undefined
}

function withOpenAttempt(event: StepEndEvent, events: TraceEvent[]): ToastContent | undefined {
  const notification = stepEndToast(event)
  const start = events.findLast(
    (e) => e.type === 'step.start' && e.ticket === event.ticket && e.step === event.step && e.attempt === event.attempt,
  )
  if (notification === undefined || start?.type !== 'step.start') {
    return notification
  }
  return { ...notification, open: { label: i18n.t('notify.open'), attempt: start.attemptId } }
}

function runEndToast(event: RunEndEvent, tickets: TicketRef[]): ToastContent {
  if (event.status === 'done') {
    return { tone: 'success', ...doneToast(tickets) }
  }
  if (event.status === 'failed') {
    return { tone: 'danger', title: i18n.t('notify.run.failed'), description: event.error, timeout: 0 }
  }
  if (event.status === 'interrupted') {
    return { tone: 'warning', title: i18n.t('notify.run.interrupted') }
  }
  return { tone: 'danger', title: i18n.t('notify.run.stalled'), description: event.waiting.join(' · '), timeout: 0 }
}

export function notificationOf(
  event: TraceEvent,
  { events, tickets }: { events: TraceEvent[]; tickets: TicketRef[] },
): ToastContent | undefined {
  if (event.type === 'step.end') {
    return withOpenAttempt(event, events)
  }
  if (event.type === 'ticket.done') {
    return { tone: 'success', title: i18n.t('notify.ticketDone', { ticket: event.ticket }) }
  }
  if (event.type === 'run.end') {
    return runEndToast(event, tickets)
  }
  return undefined
}
