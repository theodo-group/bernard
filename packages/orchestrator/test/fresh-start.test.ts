import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, TicketId } from '@bernard/contracts/ids'
import { fakeRecords, fakeRunner, fakeWorkingCopy, type Scripted } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { Delivery } from '#orchestrator/feature/delivery.ts'
import { freshStartOf } from '#orchestrator/feature/fresh-start.ts'
import { observeFeature, observeFreshStart } from '#orchestrator/record/observe.ts'
import { oneTicket, resumed, settle, start, startRecorded, ticketAt, tickets, until } from './helpers.ts'

const auto = aLinearUpstream('plan')
const ticket = id.FIRST_TICKET
const fresh = { type: 'ticket' as const, ticket, event: { type: 'fresh' as const } }

describe('starting a ticket afresh', () => {
  const failing = Array.from({ length: 3 }, () => ({ result: 'failed' as const }))
  const states: { name: string; script: Record<string, Scripted[]>; path: string }[] = [
    { name: 'at a gate', script: {}, path: 'human-review' },
    {
      name: 'parked blocked',
      script: { '01:validate': [{ result: 'blocked', error: 'no access' }] },
      path: 'validate.blocked',
    },
    {
      name: 'exhausted',
      script: { '01:validate': failing, '01:implement': [{}, {}, {}, {}, 'hang'] },
      path: 'BLOCK',
    },
  ]

  it.each(states)(
    'sends a ticket $name back to its graph start, keeping its attempts and refilling its budgets',
    async ({ script, path }) => {
      const records = fakeRecords()
      const { runner, attempts } = fakeRunner({ ...oneTicket, ...script })
      const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
      await ticketAt(run.machine, { ticket, path })
      await settle()
      const context = () => {
        const child = run.machine.getSnapshot().children[ActorId.forTicket(id.FEATURE, ticket).machineId]?.getSnapshot()
        return child !== undefined && 'context' in child ? child.context : undefined
      }
      const before = { attempts: attempts(ticket, 'implement').length }

      await run.send(fresh)
      await settle()

      const after = attempts(ticket, 'implement')
      expect(after).toEqual(Array.from({ length: after.length }, (_, index) => index + 1))
      expect(after.length).toBe(before.attempts + 1)
      expect(context()).toMatchObject({ failureCounts: {}, exhausted: [] })
      expect(records.lines(ticket)).toContainEqual({ kind: 'event', event: { type: 'fresh' } })
    },
  )

  it('refills the budgets of a ticket out of failures, and forgets its failures, resume point and step states', async () => {
    const records = fakeRecords()
    const failing = Array.from({ length: 3 }, () => ({ result: 'failed' as const }))
    const { runner } = fakeRunner({ ...oneTicket, '01:validate': failing, '01:implement': [{}, {}, {}, 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    const ticketContext = () => {
      const child = run.machine.getSnapshot().children[ActorId.forTicket(id.FEATURE, ticket).machineId]?.getSnapshot()
      return child !== undefined && 'context' in child ? child.context : undefined
    }
    await until(() => ticketContext()?.exhausted.length === 1)
    const parked = ticketContext()
    expect(parked?.failureCounts).not.toEqual({})
    expect(parked?.failures).toBeDefined()
    expect(Object.keys(parked?.steps ?? {}).length).toBeGreaterThan(1)

    await run.send(fresh)
    await settle()

    expect(ticketContext()).toMatchObject({ failureCounts: {}, exhausted: [] })
    expect(ticketContext()?.failures).toBeUndefined()
    expect(ticketContext()?.resume).toBeUndefined()
    expect(Object.keys(ticketContext()?.steps ?? {})).toEqual(['implement'])
  })

  describe('refuses a fresh start of', () => {
    const second = id.SECOND_TICKET
    const unknown = { type: 'ticket' as const, ticket: TicketId.parse('09'), event: { type: 'fresh' as const } }

    it.each([
      ['a done ticket', fresh],
      ['a ticket the feature does not hold', unknown],
      ['the feature', { type: 'fresh' as const }],
    ])('%s', async (_, command) => {
      const records = fakeRecords()
      const run = await startRecorded(aPipeline({ upstream: auto }), {
        runner: fakeRunner(tickets([ticket, []], [second, []])).runner,
        records,
      })
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      await run.send({ type: 'ticket', ticket, event: { type: 'gate.approved' } })
      await until(() => run.machine.getSnapshot().context.done.includes(ticket))

      await expect(run.send(command)).rejects.toThrow('takes no fresh start now')
      expect(records.lines(ticket).filter((line) => line.kind === 'event' && line.event.type === 'fresh')).toEqual([])
    })
  })

  describe('forgets what a human told the ticket', () => {
    const context = (run: Awaited<ReturnType<typeof startRecorded>>) => {
      const child = run.machine.getSnapshot().children[ActorId.forTicket(id.FEATURE, ticket).machineId]?.getSnapshot()
      return child !== undefined && 'context' in child ? child.context : undefined
    }

    it('a block, and runs the start step again', async () => {
      const { runner, attempts } = fakeRunner({ ...oneTicket, '01:implement': [{}, {}, 'hang'] })
      const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records: fakeRecords() })
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      await run.send({ type: 'ticket', ticket, event: { type: 'block', reason: 'wait' } })
      await settle()
      expect(context(run)?.blocked).toEqual(expect.objectContaining({ reason: 'wait' }))

      await run.send(fresh)
      await until(() => attempts(ticket, 'implement').length === 2)

      expect(context(run)?.blocked).toBeUndefined()
    })

    it('an allowance', async () => {
      const { runner } = fakeRunner({ ...oneTicket, '01:implement': [new Error('died'), {}] })
      const { workingCopy } = fakeWorkingCopy({ implement: [['.github/x.yml'], ['.github/x.yml']] })
      const pipeline = aPipeline({
        upstream: auto,
        maxCrashes: 0,
        scopes: { implement: { write: ['src/**'] } },
      })
      const run = await startRecorded(pipeline, { runner: { ...runner, workingCopy }, records: fakeRecords() })
      await ticketAt(run.machine, { ticket, path: 'implement.failed' })
      await run.send({ type: 'ticket', ticket, event: { type: 'allow', paths: ['.github/x.yml'], by: 'Ada' } })
      await settle()
      expect(context(run)?.allowed).toEqual(['.github/x.yml'])

      await run.send(fresh)
      await settle()

      expect(context(run)?.allowed).toEqual([])
    })
  })

  it('is replayed from the record: the step it interrupted logs no crash and runs no more', async () => {
    const records = fakeRecords()
    const first = fakeRunner({ ...oneTicket, '01:implement': ['hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner: first.runner, records })
    await ticketAt(run.machine, { ticket, path: 'implement.running' })
    await run.send(fresh)
    await ticketAt(run.machine, { ticket, path: 'human-review' })
    expect(first.attempts(ticket, 'implement')).toEqual([1, 2])
    run.machine.stop()

    const second = fakeRunner(oneTicket)
    const replay = resumed(second.runner, { records, onCrash: () => expect.unreachable('a fresh start is no crash') })
    await ticketAt(replay.machine, { ticket, path: 'human-review' })

    expect(records.lines(ticket).some((line) => line.kind === 'crash')).toBe(false)
    expect(second.calls.filter((call) => call.ref.actorId.ticket === ticket)).toEqual([])
  })

  describe('while the lanes of a parallel step run', () => {
    const lanes = aPipeline({
      upstream: auto,
      delivery: {
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { prompt: 'implement', onPass: 'checks' },
              checks: { parallel: ['validate', 'review'], onPass: 'human-review' },
              'human-review': { gate: true, onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
              validate: { prompt: 'validate' },
              review: { prompt: 'review' },
            },
          },
        },
      },
    })
    const hung = { '01:implement': [{}, {}], '01:validate': ['hang' as const], '01:review': ['hang' as const] }

    it('sends the ticket back to its graph start, counts the interrupted lane attempts and is replayed without a crash', async () => {
      const records = fakeRecords()
      const first = fakeRunner({ ...oneTicket, ...hung })
      const run = await startRecorded(lanes, { runner: first.runner, records })
      await ticketAt(run.machine, { ticket, path: 'checks' })
      await until(
        () => first.attempts(ticket, 'validate').length === 1 && first.attempts(ticket, 'review').length === 1,
      )

      await run.send(fresh)
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      const context = () => {
        const child = run.machine.getSnapshot().children[ActorId.forTicket(id.FEATURE, ticket).machineId]?.getSnapshot()
        return child !== undefined && 'context' in child ? child.context : undefined
      }

      expect(first.attempts(ticket, 'implement')).toEqual([1, 2])
      expect(context()).toMatchObject({ failureCounts: {}, exhausted: [] })
      expect(first.attempts(ticket, 'validate')).toEqual([1, 2])
      expect(first.attempts(ticket, 'review')).toEqual([1, 2])
      run.machine.stop()

      const second = fakeRunner(oneTicket)
      const replay = resumed(second.runner, { records, onCrash: () => expect.unreachable('a fresh start is no crash') })
      await ticketAt(replay.machine, { ticket, path: 'human-review' })

      expect(records.lines(ticket).some((line) => line.kind === 'crash')).toBe(false)
      expect(second.calls.filter((call) => call.ref.actorId.ticket === ticket)).toEqual([])
    })
  })

  it('shows a ticket at its graph start once its record is observed', async () => {
    const records = fakeRecords()
    const { runner } = fakeRunner({ ...oneTicket, '01:implement': ['hang', 'hang'] })
    const run = await startRecorded(aPipeline({ upstream: auto }), { runner, records })
    await ticketAt(run.machine, { ticket, path: 'implement.running' })
    await run.send(fresh)
    await until(() => records.lines(ticket).some((line) => line.kind === 'event'))
    run.machine.stop()

    const view = await observeFeature({
      feature: id.FEATURE,
      naming: DEFAULT_BRANCH_NAMING,
      records: records.records(),
    })

    expect(view.tickets).toEqual([expect.objectContaining({ ticket, state: 'running', step: 'implement', attempt: 2 })])
  })

  describe('with a started dependent, on a fabricated snapshot', () => {
    const [a, b, c] = [ticket, id.SECOND_TICKET, TicketId.parse('03')]
    const pipeline = aPipeline({ upstream: auto })
    function holding({
      started,
      done = [],
      stackOn = {},
    }: {
      started: TicketId[]
      done?: TicketId[]
      stackOn?: Record<string, TicketId>
    }) {
      const base = (t: TicketId) =>
        BranchName.parse(stackOn[t] === undefined ? `feat/${id.FEATURE}` : `ticket/${id.FEATURE}-${stackOn[t]}`)
      const context = {
        ...start(pipeline, fakeRunner(oneTicket).runner).getSnapshot().context,
        tickets: [
          { id: a, graph: 'ticket', dependsOn: [] },
          { id: b, graph: 'ticket', dependsOn: [a] },
          { id: c, graph: 'ticket', dependsOn: [b] },
        ],
        started,
        done,
      }
      return (target: TicketId) =>
        freshStartOf(new Delivery(context), {
          actorId: ActorId.forTicket(id.FEATURE, target),
          baseBranchOf: ({ ticket: t }) => (started.includes(t) ? base(t) : undefined),
        })
    }

    it('lists the dependents, direct or not, each with its own base branch', () => {
      const startAfresh = holding({ started: [a, b, c], stackOn: { [b]: a } })

      expect(startAfresh(a)).toEqual({
        resets: [
          { actorId: ActorId.forTicket(id.FEATURE, a), baseBranch: `feat/${id.FEATURE}` },
          { actorId: ActorId.forTicket(id.FEATURE, b), baseBranch: `ticket/${id.FEATURE}-${a}` },
          { actorId: ActorId.forTicket(id.FEATURE, c), baseBranch: `feat/${id.FEATURE}` },
        ],
      })
    })

    it('leaves out a dependent that has not started', () => {
      expect(holding({ started: [a, b] })(a)).toEqual({
        resets: [
          { actorId: ActorId.forTicket(id.FEATURE, a), baseBranch: `feat/${id.FEATURE}` },
          { actorId: ActorId.forTicket(id.FEATURE, b), baseBranch: `feat/${id.FEATURE}` },
        ],
      })
    })

    it('refuses when a dependent is done, naming it', () => {
      expect(holding({ started: [a, b], done: [b] })(a)).toEqual({
        refused: `ticket ${b} depends on ${a} and is DONE: a done ticket cannot start afresh`,
      })
    })
  })

  describe('as the records leave the feature', () => {
    const second = id.SECOND_TICKET
    async function observed(target: typeof ticket, pipeline: Partial<Parameters<typeof aPipeline>[0]> = {}) {
      const records = fakeRecords()
      const run = await startRecorded(aPipeline({ upstream: auto, ...pipeline }), {
        runner: fakeRunner(tickets([ticket, []], [second, [ticket]])).runner,
        records,
      })
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      await settle()
      run.machine.stop()
      return observeFreshStart({
        actorId: ActorId.forTicket(id.FEATURE, target),
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })
    }

    it('resets a started ticket to its own base branch', async () => {
      expect(await observed(ticket)).toEqual({
        resets: [{ actorId: ActorId.forTicket(id.FEATURE, ticket), baseBranch: `feat/${id.FEATURE}` }],
      })
    })

    it.for(['main', 'develop'])('resets a ticket to the pipeline base %s under per-ticket', async (baseBranch) => {
      const start = await observed(ticket, { baseBranch, delivery: { pullRequests: 'per-ticket' } })
      expect(start).toEqual({ resets: [{ actorId: ActorId.forTicket(id.FEATURE, ticket), baseBranch }] })
    })

    it('resets a ticket stacked on an approved ticket to that ticket’s branch', async () => {
      const records = fakeRecords()
      const perTicket = aPipeline({ upstream: auto, delivery: { pullRequests: 'per-ticket' } })
      const run = await startRecorded(perTicket, {
        runner: fakeRunner(tickets([ticket, []], [second, [ticket]])).runner,
        records,
      })
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      await run.send({ type: 'ticket', ticket, event: { type: 'gate.approved' } })
      await ticketAt(run.machine, { ticket: second, path: 'human-review' })
      await settle()
      run.machine.stop()

      const start = await observeFreshStart({
        actorId: ActorId.forTicket(id.FEATURE, second),
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })

      expect(start).toEqual({
        resets: [{ actorId: ActorId.forTicket(id.FEATURE, second), baseBranch: `ticket/${id.FEATURE}-${ticket}` }],
      })
    })

    it('refuses a ticket that is done, naming it', async () => {
      const records = fakeRecords()
      const run = await startRecorded(aPipeline({ upstream: auto }), {
        runner: fakeRunner(tickets([ticket, []], [second, []])).runner,
        records,
      })
      await ticketAt(run.machine, { ticket, path: 'human-review' })
      await run.send({ type: 'ticket', ticket, event: { type: 'gate.approved' } })
      await until(() => run.machine.getSnapshot().context.done.includes(ticket))
      await settle()
      run.machine.stop()

      const start = await observeFreshStart({
        actorId: ActorId.forTicket(id.FEATURE, ticket),
        naming: DEFAULT_BRANCH_NAMING,
        records: records.records(),
      })

      expect(start).toEqual({ refused: `ticket ${ticket} is DONE: a done ticket cannot start afresh` })
    })

    it.for([
      ['a ticket the record does not hold', TicketId.parse('09'), 'holds no ticket 09'],
      ['a ticket that has not started', second, `ticket ${second} has not started`],
    ] as const)('refuses %s', async ([, target, refused]) => {
      expect(await observed(target)).toEqual({ refused: expect.stringContaining(refused) })
    })
  })
})
