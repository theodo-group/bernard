import type { AttemptId } from '@bernard/contracts/ids'
import { ticketLane } from '@bernard/telemetry/runs/lanes'
import { toast } from '@heroui/react'
import { useRouter } from '@tanstack/react-router'
import type { TFunction } from 'i18next'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { featureLabel } from '#viewer/shared/labels.ts'
import { STATUS } from '#viewer/src/components/status.tsx'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import type { Run } from '#viewer/src/run/current-run.ts'
import type { TicketRef, TraceEvent } from '#viewer/src/run/trace.ts'
import { notificationOf } from './notification.ts'

/** Where a live run stands, for the tab's title: the step each ticket in flight is at. */
function runTitle({ view, status, live }: Run, t: TFunction): string {
  const feature = view.feature ? featureLabel(view.feature, view.slug).name : ''
  if (!live) {
    return t('notify.ended', { symbol: STATUS[status].symbol, status: t(STATUS[status].labelKey), feature })
  }
  const inFlight = view.tickets.flatMap((ticket) => {
    const lane = ticketLane(view.views[`ticket-${ticket.id}`], { driven: live })
    return lane ? [`${ticket.id} ${lane.step}`] : []
  })
  const featureStep = view.actors.feature?.[0]?.split('.')[0]
  const where = inFlight.length > 0 ? inFlight.join(', ') : (featureStep ?? t('notify.starting'))
  return t('notify.live', { where, feature })
}

/** The tab says where the run stands, so it can be followed from another tab. */
export function useDocumentTitle(run: Run): void {
  const { t, i18n: instance } = useTranslation()
  const title = t('notify.title', { where: runTitle(run, t), viewer: t('root.title') })
  const { language } = instance
  // Warning: Root resets the title on a language change, so the page applies its own again then.
  useEffect(() => {
    document.title = title
    return () => {
      document.title = i18n.t('root.title')
    }
  }, [title, language])
}

function toastEvent(
  event: TraceEvent,
  context: { events: TraceEvent[]; tickets: TicketRef[]; openAttempt: (id: AttemptId) => void },
) {
  const notification = notificationOf(event, context)
  if (notification === undefined) {
    return
  }
  const { tone, title, description, timeout, open } = notification
  const actionProps = open && {
    children: open.label,
    variant: 'tertiary' as const,
    onPress: () => context.openAttempt(open.attempt),
  }
  toast[tone](title, { description, actionProps, ...(timeout !== undefined && { timeout }) })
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
