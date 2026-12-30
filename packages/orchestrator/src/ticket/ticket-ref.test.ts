import { aPipeline, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { type TicketRef, validTickets } from './ticket-ref.ts'

describe('the tickets a tickets step returns', () => {
  const graphs = aPipeline({
    delivery: {
      graphs: {
        backend: {
          description: 'backend tickets',
          steps: {
            implement: { prompt: 'implement', onPass: 'validate' },
            validate: { prompt: 'validate', onPass: 'report' },
            report: { prompt: 'report', onPass: 'DONE' },
          },
        },
        frontend: {
          description: 'frontend tickets',
          start: 'design',
          steps: { design: { prompt: 'implement', onPass: 'report' }, report: { prompt: 'report', onPass: 'DONE' } },
        },
      },
    },
  })
  const resolve = (tickets: Partial<TicketRef>[]) =>
    validTickets(
      graphs,
      tickets.map((t) => ({ dependsOn: [], id: id.FIRST_TICKET, ...t })),
    )

  it('resolves the graph each ticket names', () => {
    expect(
      resolve([{ graph: 'backend' }, { id: id.SECOND_TICKET, graph: 'frontend', dependsOn: [id.FIRST_TICKET] }]),
    ).toMatchObject([{ graph: 'backend' }, { graph: 'frontend' }])
  })

  it('refuses no ticket at all', () => {
    expect(() => validTickets(graphs, [])).toThrow('the tickets step passed without returning any ticket')
    expect(() => validTickets(graphs, undefined)).toThrow('the tickets step passed without returning any ticket')
  })

  describe('when the downstream ends on report', () => {
    const reporting = aPipeline({
      downstream: { start: 'report', steps: { report: { prompt: 'report', onPass: 'DONE' } } },
      delivery: MERGED_DELIVERY,
    })

    it('accepts an empty list', () => {
      expect(validTickets(reporting, [])).toEqual([])
    })

    it('refuses an answer that holds no list', () => {
      expect(() => validTickets(reporting, undefined)).toThrow('the tickets step passed without returning any ticket')
    })
  })

  it('refuses duplicate ticket ids', () => {
    expect(() => resolve([{ graph: 'backend' }, { graph: 'backend' }])).toThrow('duplicate ticket ids')
  })

  it('refuses a dependency on a ticket that does not exist', () => {
    expect(() => resolve([{ graph: 'backend', dependsOn: [id.THIRD_TICKET] }])).toThrow(
      'ticket 01 depends on unknown tickets: 03',
    )
  })

  it('refuses a ticket that names no graph when there are several, listing them', () => {
    expect(() => resolve([{}])).toThrow(
      'ticket 01 names no graph, and there are several: the declared graphs are "backend", "frontend"',
    )
  })

  it('refuses a ticket that names an unknown graph, listing the declared ones', () => {
    expect(() => resolve([{ graph: 'mobile' }])).toThrow(
      'ticket 01 names the graph "mobile", which is not declared: the declared graphs are "backend", "frontend"',
    )
  })

  it('refuses a ticket that depends on itself', () => {
    expect(() => resolve([{ graph: 'backend', dependsOn: [id.FIRST_TICKET] }])).toThrow('ticket 01 depends on itself')
  })

  it('refuses tickets that depend on each other in a cycle, naming it', () => {
    expect(() =>
      resolve([
        { graph: 'backend', dependsOn: [id.THIRD_TICKET] },
        { id: id.SECOND_TICKET, graph: 'backend', dependsOn: [id.FIRST_TICKET] },
        { id: id.THIRD_TICKET, graph: 'backend', dependsOn: [id.SECOND_TICKET] },
      ]),
    ).toThrow('the tickets depend on each other in a cycle: 01 -> 03 -> 02 -> 01')
  })
})
