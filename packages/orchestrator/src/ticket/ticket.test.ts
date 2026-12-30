import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { deliveryGraphs } from '@bernard/contracts/pipeline/pipeline'
import { fakeRunner } from '@bernard/testing/doubles'
import { aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { snapshotWhen } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { createTicketMachine } from './ticket.ts'

describe('the ticket machine', () => {
  it('reports the missing runner when the pipeline has scopes but no runner was passed', async () => {
    const pipeline = aPipeline({ scopes: { implement: { write: ['src/**'] } } })
    const actor = createActor(createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery) }), {
      input: {
        actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
        naming: DEFAULT_BRANCH_NAMING,
        graph: 'ticket',
        pipeline,
      },
    })
    const failed = await snapshotWhen(
      actor.start(),
      (s) => s.context.steps[id.defaultStep('implement')]?.error !== undefined,
    )
    expect(failed.context.steps[id.defaultStep('implement')]?.error).toContain('no step runner')
  })

  it('takes no fresh start in DONE', async () => {
    const pipeline = aPipeline({
      delivery: {
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { prompt: 'implement', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const { runner } = fakeRunner({})
    const actor = createActor(createTicketMachine(pipeline, { graphs: deliveryGraphs(pipeline.delivery), runner }), {
      input: {
        actorId: ActorId.forTicket(id.FEATURE, id.FIRST_TICKET),
        naming: DEFAULT_BRANCH_NAMING,
        graph: 'ticket',
        pipeline,
      },
    })
    const done = await snapshotWhen(actor.start(), (s) => s.status === 'done')

    expect(done.can({ type: 'fresh' })).toBe(false)
  })
})
