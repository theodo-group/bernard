import { TicketId } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import type { TraceEvent } from '#viewer/src/run/trace.ts'
import { notificationOf } from './notification.ts'

const at = '2026-12-01T10:00:00.000Z'

function parsed(line: object): TraceEvent {
  const event = parseTraceLine(JSON.stringify(line))
  if (event === undefined) {
    throw new Error(`not a trace event: ${JSON.stringify(line)}`)
  }
  return event
}

const request = {
  feature: 'invoices',
  branch: 'ticket/invoices-01',
  baseBranch: 'main',
  ticket: '01',
  step: 'implement',
  attempt: 2,
  prompt: { params: {} },
  subagents: [],
  handoff: 'implement',
}
const placed = { where: 'ticket-01', ticket: '01', step: 'implement', attempt: 2 }
const start = parsed({
  ...placed,
  at,
  type: 'step.start',
  attemptId: 'ticket-01/implement-2',
  supervisor: 'none',
  request,
})
const stepEnd = (end: object) => parsed({ ...placed, at, type: 'step.end', request, ...end })
const crashed = stepEnd({ error: 'the session died' })
const failed = stepEnd({ outcome: { result: 'failed', failureClass: 'checks-red', decisions: [] } })
const blocked = stepEnd({ outcome: { result: 'blocked', error: 'no access to the tracker', decisions: [] } })
const passed = stepEnd({ outcome: { result: 'passed', decisions: [] } })
const featureFailed = parsed({
  where: 'feature',
  step: 'plan',
  attempt: 1,
  at,
  type: 'step.end',
  request: { ...request, ticket: undefined, step: 'plan', attempt: 1, handoff: 'plan' },
  outcome: { result: 'failed', failureClass: 'thin-plan', decisions: [] },
})
const delivered = parsed({ at, type: 'ticket.done', ticket: '01' })
const runEnd = (end: object) => parsed({ at, type: 'run.end', done: [], waiting: [], ...end })
const tickets = [{ id: TicketId.parse('01'), dependsOn: [] }]
const context = { events: [start], tickets }

afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('the notification of a trace event', () => {
  it('announces a crashed step of a ticket in English, with the start of its error and a way to open the attempt', async () => {
    await i18n.changeLanguage('en')
    expect(notificationOf(crashed, context)).toEqual({
      tone: 'danger',
      title: 'ticket 01: implement #2 crashed',
      description: 'the session died',
      open: { label: 'Open', attempt: 'ticket-01/implement-2' },
    })
  })

  it('announces a crashed step in French when the page is in French', async () => {
    await i18n.changeLanguage('fr')
    expect(notificationOf(crashed, context)).toEqual({
      tone: 'danger',
      title: 'ticket 01 : implement #2 a planté',
      description: 'the session died',
      open: { label: 'Voir', attempt: 'ticket-01/implement-2' },
    })
  })

  it('cuts a crashed step’s error to its first 200 characters', async () => {
    const long = stepEnd({ error: 'x'.repeat(250) })
    expect(notificationOf(long, context)?.description).toBe('x'.repeat(200))
  })

  it.each([
    { language: 'en', title: 'ticket 01: implement #2 failed' },
    { language: 'fr', title: 'ticket 01 : implement #2 a échoué' },
  ])('warns of a failed step with its failure class, in $language', async ({ language, title }) => {
    await i18n.changeLanguage(language)
    expect(notificationOf(failed, context)).toMatchObject({ tone: 'warning', title, description: 'checks-red' })
  })

  it.each([
    { language: 'en', title: 'ticket 01: implement #2 is blocked' },
    { language: 'fr', title: 'ticket 01 : implement #2 est bloqué' },
  ])('announces a blocked step with its error, in $language', async ({ language, title }) => {
    await i18n.changeLanguage(language)
    expect(notificationOf(blocked, context)).toMatchObject({
      tone: 'danger',
      title,
      description: 'no access to the tracker',
    })
  })

  it('names the feature lane of a step of the feature, and offers no attempt to open when its start is not in the trace', () => {
    expect(notificationOf(featureFailed, context)).toEqual({
      tone: 'warning',
      title: 'feature: plan #1 failed',
      description: 'thin-plan',
    })
  })

  it('stays quiet on a passed step', () => {
    expect(notificationOf(passed, context)).toBeUndefined()
  })

  it.each([
    { language: 'en', title: 'Ticket 01 delivered' },
    { language: 'fr', title: 'Ticket 01 livré' },
  ])('announces a delivered ticket, in $language', async ({ language, title }) => {
    await i18n.changeLanguage(language)
    expect(notificationOf(delivered, context)).toEqual({ tone: 'success', title })
  })

  it.each([
    {
      status: 'failed',
      end: { status: 'failed', error: 'the tracker is down' },
      en: { tone: 'danger', title: 'The run failed', description: 'the tracker is down', timeout: 0 },
      fr: { tone: 'danger', title: 'Le run a échoué', description: 'the tracker is down', timeout: 0 },
    },
    {
      status: 'interrupted',
      end: { status: 'interrupted' },
      en: { tone: 'warning', title: 'The run was interrupted' },
      fr: { tone: 'warning', title: 'Le run a été interrompu' },
    },
    {
      status: 'stalled',
      end: { status: 'stalled', waiting: ['ticket-01', 'ticket-02'] },
      en: { tone: 'danger', title: 'The run stopped', description: 'ticket-01 · ticket-02', timeout: 0 },
      fr: { tone: 'danger', title: 'Le run s’est arrêté', description: 'ticket-01 · ticket-02', timeout: 0 },
    },
    {
      status: 'done',
      end: { status: 'done' },
      en: { tone: 'success', title: 'Feature delivered', description: 'Every ticket has its pull request.' },
      fr: { tone: 'success', title: 'Fonctionnalité livrée', description: 'Chaque ticket a sa pull request.' },
    },
  ])(
    'announces a $status run in the language of the page at that moment, after a switch too',
    async ({ end, en, fr }) => {
      const event = runEnd(end)
      await i18n.changeLanguage('en')
      expect(notificationOf(event, context)).toEqual(en)
      await i18n.changeLanguage('fr')
      expect(notificationOf(event, context)).toEqual(fr)
      await i18n.changeLanguage('en')
      expect(notificationOf(event, context)).toEqual(en)
    },
  )

  it('stays quiet on an event that announces nothing', () => {
    expect(notificationOf(start, context)).toBeUndefined()
  })
})

describe('the toast of a done run', () => {
  const done = runEnd({ status: 'done' })
  const doneToast = () => {
    const { title, description } = notificationOf(done, { events: [], tickets: [] }) ?? {}
    return { title, description }
  }

  it('reads as an ending with no tickets when the run had no ticket', async () => {
    await i18n.changeLanguage('fr')
    expect(doneToast()).toEqual({ title: 'Fonctionnalité terminée', description: 'Aucun ticket à livrer.' })
  })

  it('reads in English as an ending with no tickets when the run had no ticket', async () => {
    await i18n.changeLanguage('en')
    expect(doneToast()).toEqual({ title: 'Feature finished', description: 'No ticket to deliver.' })
  })
})
