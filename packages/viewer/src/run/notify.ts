import type { AttemptId } from '@bernard/contracts/ids'
import { ticketLane } from '@bernard/telemetry/runs/lanes'
import { toast } from '@heroui/react'
import { useRouter } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { featureLabel } from '#viewer/shared/labels.ts'
import { STATUS } from '#viewer/src/components/status.tsx'
import type { Run } from './current-run.ts'
import { doneToast } from './done-toast.ts'
import type { RunEndEvent, StepEndEvent, TicketRef, TraceEvent } from './trace.ts'

/** Where a live run stands, for the tab's title: the step each ticket in flight is at. */
function runTitle({ view, status, live }: Run, t: TFunction): string {
  const feature = view.feature ? featureLabel(view.feature, view.slug).name : ''
  if (!live) {
    return t('feature.tabTitle.ended', { symbol: STATUS[status].symbol, status: t(STATUS[status].labelKey), feature })
  }
  const inFlight = view.tickets.flatMap((ticket) => {
    const lane = ticketLane(view.views[`ticket-${ticket.id}`], { driven: live })
    return lane ? [`${ticket.id} ${lane.step}`] : []
  })
  const featureStep = view.actors.feature?.[0]?.split('.')[0]
  const where = inFlight.length > 0 ? inFlight.join(', ') : (featureStep ?? t('feature.tabTitle.starting'))
  return t('feature.tabTitle.live', { where, feature })
}

/** The tab says where the run stands, so it can be followed from another tab. */
export function useDocumentTitle(run: Run): void {
  const { t, i18n } = useTranslation()
  const viewer = t('root.title')
  const title = `${runTitle(run, t)} — ${viewer}`
  const { language } = i18n
  // Warning: Root resets the title on a language change, so the page applies its own again then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the language only re-runs the effect
  useEffect(() => {
    document.title = title
    return () => {
      document.title = viewer
    }
  }, [title, viewer, language])
}

const who = (event: StepEndEvent) => (event.ticket ? `ticket ${event.ticket}` : 'feature')

type ToastAction = { children: string; variant: 'tertiary'; onPress: () => void } | undefined

function toastStep(event: StepEndEvent, action: ToastAction) {
  const step = `${who(event)} : ${event.step} #${event.attempt}`
  if (event.error !== undefined) {
    toast.danger(`${step} a planté`, { description: event.error.slice(0, 200), actionProps: action })
  } else if (event.outcome?.result === 'failed') {
    toast.warning(`${step} a échoué`, { description: event.outcome.failureClass, actionProps: action })
  } else if (event.outcome?.result === 'blocked') {
    toast.danger(`${step} est bloqué`, { description: event.outcome.error?.slice(0, 200), actionProps: action })
  }
}

function toastStepEnd(
  event: StepEndEvent,
  { events, openAttempt }: { events: TraceEvent[]; openAttempt: (id: AttemptId) => void },
) {
  const start = events.findLast(
    (e) => e.type === 'step.start' && e.ticket === event.ticket && e.step === event.step && e.attempt === event.attempt,
  )
  const action: ToastAction =
    start?.type === 'step.start'
      ? { children: 'Voir', variant: 'tertiary' as const, onPress: () => openAttempt(start.attemptId) }
      : undefined
  toastStep(event, action)
}

function toastRunEnd(event: RunEndEvent, tickets: TicketRef[]) {
  if (event.status === 'done') {
    const { title, description } = doneToast(tickets)
    toast.success(title, { description })
  } else if (event.status === 'failed') {
    toast.danger('Le run a échoué', { description: event.error, timeout: 0 })
  } else if (event.status === 'interrupted') {
    toast.warning('Le run a été interrompu')
  } else {
    toast.danger('Le run s’est arrêté', { description: event.waiting.join(' · '), timeout: 0 })
  }
}

function toastEvent(
  event: TraceEvent,
  context: { events: TraceEvent[]; tickets: TicketRef[]; openAttempt: (id: AttemptId) => void },
) {
  if (event.type === 'step.end') {
    toastStepEnd(event, context)
  } else if (event.type === 'ticket.done') {
    toast.success(`Ticket ${event.ticket} livré`)
  } else if (event.type === 'run.end') {
    toastRunEnd(event, context.tickets)
  }
}

/**
 * Toasts what happens while the page is open: a step that failed or crashed, a ticket delivered, the run's end.
 * The trace's backlog, written before the page opened, stays quiet.
 */
export function useRunToasts(runId: string, { events, tickets }: { events: TraceEvent[]; tickets: TicketRef[] }): void {
  const router = useRouter()
  const openedAt = useRef(Date.now())
  // The trace is resent whole on a reconnection: an event is toasted once.
  const toasted = useRef(new Set<string>())

  useEffect(() => {
    const openAttempt = (id: AttemptId) =>
      router.navigate({ to: '.', search: (previous) => ({ ...previous, attempt: `${runId}/${id}` }) })

    for (const event of events) {
      if (new Date(event.at).getTime() < openedAt.current) {
        continue
      }
      const key = `${event.at} ${event.type}`
      if (toasted.current.has(key)) {
        continue
      }
      toasted.current.add(key)

      toastEvent(event, { events, tickets, openAttempt })
    }
  }, [events, tickets, router, runId])
}
