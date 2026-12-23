import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { NewIssue, Tracker } from '@bernard/contracts/tracker'
import type { TicketRef } from '@bernard/orchestrator/ticket/ticket-ref'
import { describe, expect, it } from 'vitest'
import { type TrackReport, trackTickets } from './track.ts'

const FEATURE = FeatureName.parse('invoices')
const A = TicketId.parse('01')
const B = TicketId.parse('02')
const C = TicketId.parse('03')

const ref = (id: TicketId, extra: Partial<TicketRef> = {}): TicketRef => ({ id, dependsOn: [], ...extra })

function recordingTracker({ refuses = [] }: { refuses?: string[] | undefined } = {}) {
  const calls: string[] = []
  const created: NewIssue[] = []
  const links: { from: string; to: string }[] = []
  let next = 5
  const unused = () => Promise.reject(new Error('not used here'))
  const tracker: Tracker = {
    keyOf: () => undefined,
    featureOf: (key) => key,
    read: unused,
    exists: unused,
    checkStatuses: unused,
    open: unused,
    move: unused,
    create: async (issue) => {
      calls.push('create')
      if (refuses.includes(issue.title)) {
        throw new Error(`Jira refused ${issue.title}`)
      }
      created.push(issue)
      return `EXP-${next++}`
    },
    link: async (link) => {
      calls.push('link')
      links.push(link)
    },
  }
  return { tracker, calls, created, links }
}

async function track(
  tickets: TicketRef[],
  {
    files = {},
    trackerKey,
    refuses,
    recorded = [],
  }: {
    files?: Record<string, string>
    trackerKey?: string
    refuses?: string[] | undefined
    recorded?: TicketId[]
  } = {},
) {
  const double = recordingTracker({ refuses })
  const reports: TrackReport[] = []
  const createdKeys: { ticket: TicketId; trackerKey: string }[] = []
  const live = trackTickets(double.tracker, {
    feature: FEATURE,
    trackerKey,
    readTicketFile: async ({ ticket }) => files[ticket],
    report: (report) => reports.push(report),
  })
  await live(
    tickets.filter((ticket) => ticket.trackerKey === undefined),
    {
      tickets,
      recorded,
      created: async (ticket, key) => {
        createdKeys.push({ ticket, trackerKey: key })
      },
    },
  )
  return { ...double, reports, createdKeys }
}

describe('creating the issues of a feature’s tickets', () => {
  it('creates an issue for a ticket without a key, and none for a ticket whose plan names one', async () => {
    const { created, createdKeys } = await track([ref(A), ref(B, { trackerKey: 'EXP-2' })])

    expect(created).toHaveLength(1)
    expect(createdKeys).toEqual([{ ticket: A, trackerKey: 'EXP-5' }])
  })

  it('titles the issue with the ticket’s title, or its id, and describes it with the ticket’s file as it is', async () => {
    const file = '# Create it\n\n- [ ] one\n'
    const { created } = await track([ref(A, { title: 'Create it' }), ref(B)], { files: { [A]: file } })

    expect(created).toEqual([
      { title: 'Create it', markdown: file },
      { title: '02', markdown: '' },
    ])
  })

  it('puts the issue under the feature’s own issue when the run started from one', async () => {
    const { created } = await track([ref(A)], { trackerKey: 'EXP-1' })

    expect(created).toEqual([{ title: '01', markdown: '', parent: 'EXP-1' }])
  })

  it('gives the issue no parent when the feature has no issue', async () => {
    const { created } = await track([ref(A)])

    expect(created[0]).not.toHaveProperty('parent')
  })

  it('creates the issues one at a time in the tickets’ order, each recorded before the next create', async () => {
    const order: string[] = []
    const { tracker } = recordingTracker()
    const live = trackTickets(
      {
        ...tracker,
        create: async (issue) => {
          order.push(`create ${issue.title}`)
          return `EXP-${order.length}`
        },
      },
      {
        feature: FEATURE,
        trackerKey: undefined,
        readTicketFile: async () => undefined,
        report: () => undefined,
      },
    )
    await live([ref(A), ref(B)], {
      tickets: [ref(A), ref(B)],
      recorded: [],
      created: async (ticket) => {
        order.push(`record ${ticket}`)
      },
    })

    expect(order).toEqual(['create 01', 'record 01', 'create 02', 'record 02'])
  })

  it('links each dependency to its dependent, the dependency blocking it', async () => {
    const { links } = await track([ref(A), ref(B, { dependsOn: [A] }), ref(C, { dependsOn: [A, B] })])

    expect(links).toEqual([
      { from: 'EXP-5', to: 'EXP-6' },
      { from: 'EXP-5', to: 'EXP-7' },
      { from: 'EXP-6', to: 'EXP-7' },
    ])
  })

  it('links nothing between two keys the plan gives', async () => {
    const { calls } = await track([ref(A, { trackerKey: 'EXP-2' }), ref(B, { trackerKey: 'EXP-3', dependsOn: [A] })])

    expect(calls).toEqual([])
  })

  it('links a created issue to the dependency whose key was already known', async () => {
    const { links } = await track([ref(A, { trackerKey: 'EXP-2' }), ref(B, { dependsOn: [A] })])

    expect(links).toEqual([{ from: 'EXP-2', to: 'EXP-5' }])
  })

  it('links the pairs of the issues an interrupted run created and recorded', async () => {
    const { links, calls } = await track(
      [ref(A, { trackerKey: 'EXP-2' }), ref(B, { trackerKey: 'EXP-3', dependsOn: [A] })],
      { recorded: [A, B] },
    )

    expect(calls).toEqual(['link'])
    expect(links).toEqual([{ from: 'EXP-2', to: 'EXP-3' }])
  })

  it('reports each issue created and each link made', async () => {
    const { reports } = await track([ref(A), ref(B, { dependsOn: [A] })])

    expect(reports).toEqual([
      { kind: 'create', actorId: ActorId.forTicket(FEATURE, A), trackerKey: 'EXP-5' },
      { kind: 'create', actorId: ActorId.forTicket(FEATURE, B), trackerKey: 'EXP-6' },
      { kind: 'link', from: 'EXP-5', to: 'EXP-6' },
    ])
  })
})

describe('a tracker that refuses', () => {
  it('leaves the ticket whose create failed with no key, reports the error, and creates the others', async () => {
    const { createdKeys, reports } = await track([ref(A), ref(B)], { refuses: ['01'] })

    expect(createdKeys).toEqual([{ ticket: B, trackerKey: 'EXP-5' }])
    expect(reports).toEqual([
      { kind: 'create', actorId: ActorId.forTicket(FEATURE, A), error: 'Jira refused 01' },
      { kind: 'create', actorId: ActorId.forTicket(FEATURE, B), trackerKey: 'EXP-5' },
    ])
  })

  it('links no pair that holds a ticket whose create failed', async () => {
    const { links } = await track([ref(A), ref(B, { dependsOn: [A] }), ref(C, { dependsOn: [B] })], { refuses: ['01'] })

    expect(links).toEqual([{ from: 'EXP-5', to: 'EXP-6' }])
  })

  it('reports a failed link and links the pairs after it', async () => {
    const { tracker } = recordingTracker()
    const links: string[] = []
    const reports: TrackReport[] = []
    const live = trackTickets(
      {
        ...tracker,
        create: async (issue) => `EXP-${issue.title}`,
        link: async ({ from }) => {
          if (from === 'EXP-01') {
            throw new Error('link refused')
          }
          links.push(from)
        },
      },
      {
        feature: FEATURE,
        trackerKey: undefined,
        readTicketFile: async () => undefined,
        report: (report) => reports.push(report),
      },
    )
    const tickets = [ref(A), ref(B, { dependsOn: [A] }), ref(C, { dependsOn: [B] })]
    await live(tickets, { tickets, recorded: [], created: async () => undefined })

    expect(links).toEqual(['EXP-02'])
    expect(reports.filter((report) => report.kind === 'link')).toEqual([
      { kind: 'link', from: 'EXP-01', to: 'EXP-02', error: 'link refused' },
      { kind: 'link', from: 'EXP-02', to: 'EXP-03' },
    ])
  })
})
