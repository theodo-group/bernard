import { describe, expect, it } from 'vitest'
import { BATCH_LINES, hygieneTickets } from './hygiene.ts'

const batches = (sizes: Record<string, number>) =>
  hygieneTickets({ app: Object.keys(sizes), tests: [] }, new Map(Object.entries(sizes))).map(({ files }) => files)

describe('the hygiene tickets', () => {
  it('fill a batch up to its cap, then start another', () => {
    expect(batches({ 'a.ts': BATCH_LINES - 1, 'b.ts': 1, 'c.ts': 1 })).toEqual([['a.ts', 'b.ts'], ['c.ts']])
  })

  it('give a file over the cap a batch of its own', () => {
    expect(batches({ 'a.ts': 1, 'b.ts': BATCH_LINES + 1, 'c.ts': 1 })).toEqual([['a.ts'], ['b.ts'], ['c.ts']])
  })

  it('number the app code then the tests, never both in one ticket', () => {
    const tickets = hygieneTickets({ app: ['a.ts'], tests: ['a.test.ts'] }, new Map())
    expect(tickets).toEqual([
      { id: '01', title: 'Improve the app code', graph: 'app-hygiene', files: ['a.ts'] },
      { id: '02', title: 'Improve the tests', graph: 'test-hygiene', files: ['a.test.ts'] },
    ])
  })

  it('are none when no file changed', () => {
    expect(hygieneTickets({ app: [], tests: [] }, new Map())).toEqual([])
  })
})
