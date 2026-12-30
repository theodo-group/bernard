import { TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { clearRecords, featureTaken, PastRecordError, RecordError, readFeatureRecords } from './records.ts'

const START = JSON.stringify({ kind: 'start', name: 'default', pipeline: {} })
const PAST_START = JSON.stringify({
  kind: 'start',
  name: 'feature',
  factory: { version: '0.1.4' },
  pipeline: {
    upstream: [{ id: 'plan', mode: 'auto' }],
    delivery: { graphs: { ticket: { start: 'implement', steps: { implement: { command: 'make', onPass: 'DONE' } } } } },
  },
})
const TICKETS = JSON.stringify({
  kind: 'result',
  step: 'tickets',
  attempt: 1,
  outcome: { result: 'passed', decisions: [], tickets: [{ id: '01', dependsOn: [] }] },
})

function over({ feature, tickets = [] }: { feature?: string; tickets?: string[] }) {
  const calls: string[] = []
  const records = {
    read: async () => feature,
    tickets: async () => tickets.map((ticket) => TicketId.parse(ticket)),
    clear: async () => {
      calls.push('clear')
    },
  }
  const runner = {
    discard: async ({ ticket }: { ticket: string }) => {
      calls.push(`discard ${ticket}`)
    },
    restartFeature: async () => {
      calls.push('restart')
    },
  }
  const said: string[] = []
  const clearing = (fresh: boolean) =>
    clearRecords(
      { records, runner },
      { feature: id.FEATURE, baseBranch: id.MAIN_BRANCH, fresh, say: (line) => said.push(line) },
    )
  return { clearing, calls, said }
}

describe('a run on a feature that may have records', () => {
  it('starts when the feature has no record and no ticket has one', async () => {
    const { clearing, calls } = over({})

    await clearing(false)

    expect(calls).toEqual([])
  })

  it('is refused on a feature that has a record, which a resume carries on', async () => {
    const { clearing, calls } = over({ feature: `${START}\n` })

    await expect(clearing(false)).rejects.toThrow(
      'feature invoices has a record: `bernard resume invoices` carries it on',
    )
    expect(calls).toEqual([])
  })

  it('clears a record whose pipeline this version refuses, when it is fresh', async () => {
    const { clearing, calls } = over({ feature: `${PAST_START}\n${TICKETS}\n` })

    await clearing(true)

    expect(calls).toEqual(['clear', 'discard 01', 'restart'])
  })

  const restarted = 'feature invoices: restarted from the base branch, with its tickets 01, 02'
  const unread =
    'feature invoices: part of its record does not parse: a ticket listed only there keeps its working copy'

  it.each([
    { where: 'its start line', feature: `{"kind":\n${TICKETS}\n`, lines: [restarted] },
    { where: 'a later line', feature: `${START}\n${TICKETS}\n{"kind":"res\n`, lines: [unread, restarted] },
  ])(
    'clears a record that does not parse at $where, when it is fresh, with the tickets it still lists',
    async ({ feature, lines }) => {
      const { clearing, calls, said } = over({ feature, tickets: ['02'] })

      await clearing(true)

      expect(calls).toEqual(['clear', 'discard 01', 'discard 02', 'restart'])
      expect(said).toEqual(lines)
    },
  )

  it('is refused on a feature that has the record of a ticket only, which a fresh run clears', async () => {
    const { clearing, calls } = over({ tickets: ['01'] })

    const refused = clearing(false)

    await expect(refused).rejects.toBeInstanceOf(RecordError)
    await expect(refused).rejects.toThrow('feature invoices has the records of its tickets 01: `bernard run --fresh`')
    expect(calls).toEqual([])
  })

  it('clears the records, then discards each ticket the record lists or the records hold, and restarts the feature', async () => {
    const { clearing, calls, said } = over({ feature: `${START}\n${TICKETS}\n`, tickets: ['02'] })

    await clearing(true)

    expect(calls).toEqual(['clear', 'discard 01', 'discard 02', 'restart'])
    expect(said).toEqual(['feature invoices: restarted from the base branch, with its tickets 01, 02'])
  })

  it('starts again a feature with no records at all without restarting anything', async () => {
    const { clearing, calls } = over({})

    await clearing(true)

    expect(calls).toEqual([])
  })
})

describe('a feature name taken by records', () => {
  const reads = ({ feature, tickets = [] }: { feature?: string; tickets?: string[] }) => ({
    read: async () => feature,
    tickets: async () => tickets.map((ticket) => TicketId.parse(ticket)),
  })

  it('is taken when the feature has a record', async () => {
    expect(await featureTaken(reads({ feature: `${START}\n` }), id.FEATURE)).toBe(true)
  })

  it('is taken when only records of its tickets hold it', async () => {
    expect(await featureTaken(reads({ tickets: ['01'] }), id.FEATURE)).toBe(true)
  })

  it('is free when neither the feature nor a ticket has a record', async () => {
    expect(await featureTaken(reads({}), id.FEATURE)).toBe(false)
  })
})

describe('the records a command reads', () => {
  it('are the feature’s, then each ticket the feature lists', async () => {
    const read: (string | undefined)[] = []
    const records = await readFeatureRecords(
      {
        read: async (actorId) => {
          read.push(actorId.ticket)
          return actorId.ticket === undefined ? `${START}\n${TICKETS}\n` : ''
        },
      },
      id.FEATURE,
    )

    expect(read).toEqual([undefined, '01'])
    expect(records?.feature).toHaveLength(2)
  })

  it('are none for a feature without a record', async () => {
    expect(await readFeatureRecords({ read: async () => undefined }, id.FEATURE)).toBeUndefined()
  })
})

describe('a resume of a feature on a pipeline this version refuses', () => {
  const read = (ticket: string) =>
    readFeatureRecords(
      { read: async (actorId) => (actorId.ticket === undefined ? `${PAST_START}\n${TICKETS}\n` : ticket) },
      id.FEATURE,
    )
  const Implemented = JSON.stringify({
    kind: 'result',
    step: 'implement',
    attempt: 1,
    outcome: { result: 'passed', decisions: [] },
  })

  it('names the version to finish it on, and the command that starts it again', async () => {
    const refusal = read('')

    await expect(refusal).rejects.toThrow(PastRecordError)
    await expect(refusal).rejects.toThrow(
      'feature invoices was started by Bernard 0.1.4, on a pipeline this version cannot resume: finish it on that version, or start it again from scratch with `bernard run invoices --fresh`',
    )
  })

  it('names the skills its agent steps ran, which this version replaced by prompts', async () => {
    const skillStart = JSON.stringify({
      kind: 'start',
      name: 'feature',
      factory: { version: '0.1.9' },
      pipeline: {
        upstream: { start: 'tickets', steps: { tickets: { onPass: 'DELIVER' } } },
        delivery: {
          graphs: { ticket: { start: 'implement', steps: { implement: { skill: 'build', onPass: 'DONE' } } } },
        },
      },
    })
    const refusal = readFeatureRecords(
      { read: async (actorId) => (actorId.ticket === undefined ? `${skillStart}\n${TICKETS}\n` : '') },
      id.FEATURE,
    )

    await expect(refusal).rejects.toThrow(
      'feature invoices was started by Bernard 0.1.9, whose agent steps ran skills: this version starts each agent step from the prompt the config gives it, and cannot resume them: finish it on that version, or start it again from scratch with `bernard run invoices --fresh`',
    )
  })

  it('says it has nothing to resume when it is done', async () => {
    await expect(read(`${Implemented}\n`)).rejects.toThrow(
      'feature invoices is done, run by Bernard 0.1.4: nothing to resume',
    )
  })
})
