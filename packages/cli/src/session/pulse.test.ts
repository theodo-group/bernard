import type { TicketId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { releaseDone } from './pulse.ts'

const pipeline = PipelineSchema.parse({
  delivery: {
    graphs: {
      ticket: {
        start: 'build',
        steps: {
          build: { prompt: 'Do the step.', onPass: 'merge' },
          merge: { segment: 'merge', exits: { merged: 'DONE' } },
        },
      },
    },
  },
})

function pulseOf(release: () => Promise<void>) {
  const landed: string[] = []
  const said: string[] = []
  const releasing: Promise<void>[] = []
  const pulse = {
    featureRun: {
      pipeline,
      settled: async () => {},
      land: async (ticket: TicketId) => {
        landed.push(ticket)
      },
    },
    session: { say: (line: string) => said.push(line), trace: () => {}, runner: { release } },
    options: { feature: id.FEATURE },
    released: new Set<string>(),
    releasing,
    landing: 0,
  }
  releaseDone(pulse, {
    context: {
      done: [id.FIRST_TICKET],
      tickets: [{ id: id.FIRST_TICKET, title: 'A ticket', dependsOn: [], graph: 'ticket' }],
    },
  })
  return { pulse, landed, said }
}

describe('the landing of a done ticket', () => {
  it('records the landing even when its worktree cannot be released, and only reports the release', async () => {
    const { pulse, landed, said } = pulseOf(async () => {
      throw new Error('the worktree stays')
    })

    await Promise.all(pulse.releasing)

    expect(landed).toEqual([id.FIRST_TICKET])
    expect(said).toContain(`release ${id.FIRST_TICKET} failed: Error: the worktree stays`)
    expect(pulse.landing).toBe(0)
  })

  it('records the landing before it releases the worktree', async () => {
    const order: string[] = []
    const { pulse, landed } = pulseOf(async () => {
      order.push(`released after ${landed.length} landing`)
    })

    await Promise.all(pulse.releasing)

    expect(order).toEqual(['released after 1 landing'])
  })
})
