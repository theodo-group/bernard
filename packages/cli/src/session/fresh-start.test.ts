import { ActorId } from '@bernard/contracts/actor-id'
import { TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { RecordError } from '#cli/records/records.ts'
import { confirmedResets } from './fresh-start.ts'

describe('starting a ticket afresh', () => {
  const first = ActorId.forTicket(id.FEATURE, TicketId.parse('01'))
  const second = ActorId.forTicket(id.FEATURE, TicketId.parse('02'))
  const resets = [
    { actorId: first, baseBranch: id.MAIN_BRANCH },
    { actorId: second, baseBranch: id.MAIN_BRANCH },
  ]

  function resetting({
    ask,
    yes = false,
    failing,
  }: {
    ask?: (question: string) => Promise<boolean>
    yes?: boolean
    failing?: string
  }) {
    const discarded: string[] = []
    const said: string[] = []
    const runner = {
      discard: async ({ ticket }: { ticket?: string }, base: string) => {
        if (ticket === failing) {
          throw new Error('workspace unreachable')
        }
        discarded.push(`${ticket} ${base}`)
      },
    }
    const start = (some: typeof resets) =>
      confirmedResets({ runner, ask, yes, say: (line) => said.push(line) }, { actorId: first, resets: some })
    return { start, discarded, said }
  }

  it('resets a ticket that nothing depends on to its base branch, without asking, once what it returns runs', async () => {
    const { start, discarded, said } = resetting({})

    const reset = await start(resets.slice(0, 1))
    expect(discarded).toEqual([])

    await reset()

    expect(discarded).toEqual([`01 ${id.MAIN_BRANCH}`])
    expect(said).toEqual(['feature invoices: ticket 01 reset to its base branch'])
  })

  it('lists the tickets that reset with it, and resets them all when the answer is yes', async () => {
    const questions: string[] = []
    const { start, discarded, said } = resetting({
      ask: async (question) => {
        questions.push(question)
        return true
      },
    })

    await (await start(resets))()

    expect(questions).toEqual([
      'Starting ticket 01 afresh also resets the tickets that depend on it: 02. Go on? [y/N] ',
    ])
    expect(discarded).toEqual([`01 ${id.MAIN_BRANCH}`, `02 ${id.MAIN_BRANCH}`])
    expect(said).toEqual(['feature invoices: ticket 01, 02 reset to their base branches'])
  })

  it('resets none of them when the answer is no', async () => {
    const { start, discarded, said } = resetting({ ask: async () => false })

    await expect(start(resets)).rejects.toThrow('nothing was reset')
    expect(discarded).toEqual([])
    expect(said).toEqual([])
  })

  it('is refused without a terminal, naming --yes, and resets nothing', async () => {
    const { start, discarded } = resetting({})

    await expect(start(resets)).rejects.toThrow(
      new RecordError('starting ticket 01 afresh also resets 02: pass --yes to go on without asking'),
    )
    expect(discarded).toEqual([])
  })

  it('goes through without asking under --yes', async () => {
    const { start, discarded } = resetting({ yes: true })

    await (await start(resets))()

    expect(discarded).toEqual([`01 ${id.MAIN_BRANCH}`, `02 ${id.MAIN_BRANCH}`])
  })

  it('says which tickets were reset when a later one cannot be, and how to finish the job', async () => {
    const { start, discarded, said } = resetting({ yes: true, failing: '02' })

    const reset = await start(resets)

    await expect(reset()).rejects.toThrow(
      'ticket 02 could not be reset (01 already was): run `bernard run invoices -t 01 --fresh` again once it is fixed: workspace unreachable',
    )
    expect(discarded).toEqual([`01 ${id.MAIN_BRANCH}`])
    expect(said).toEqual([])
  })

  it('says that no ticket was reset when the first one cannot be', async () => {
    const { start, discarded, said } = resetting({ yes: true, failing: '01' })

    const reset = await start(resets)

    await expect(reset()).rejects.toThrow(
      'ticket 01 could not be reset: run `bernard run invoices -t 01 --fresh` again once it is fixed: workspace unreachable',
    )
    expect(discarded).toEqual([])
    expect(said).toEqual([])
  })
})
