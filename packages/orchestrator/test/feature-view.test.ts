import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { featureView, trackerEvents } from '#orchestrator/status/status.ts'
import { at, oneTicket, startRecorded, ticketAt } from './helpers.ts'

const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })

describe('the view of a feature', () => {
  it('shows a running upstream step as running, never as left', async () => {
    const { runner } = fakeRunner({ plan: ['hang'] })
    const run = await startRecorded(pipeline, { runner, records: fakeRecords() })
    await at(run.actor, 'plan')

    expect(featureView(id.FEATURE, run.actor.getSnapshot()).upstream).toMatchObject({
      state: 'running',
      step: 'plan',
    })
    run.actor.stop()
  })

  it('shows a running ticket as running, never as left', async () => {
    const { runner } = fakeRunner({ ...oneTicket, [`${id.FIRST_TICKET}:implement`]: ['hang'] })
    const run = await startRecorded(pipeline, { runner, records: fakeRecords() })
    await ticketAt(run.actor, { ticket: id.FIRST_TICKET, path: 'implement' })

    const view = featureView(id.FEATURE, run.actor.getSnapshot())
    expect(view.tickets).toHaveLength(1)
    expect(view.tickets[0]).toMatchObject({ ticket: id.FIRST_TICKET, state: 'running', step: 'implement' })
    run.actor.stop()
  })

  it('reads a feature whose upstream ended it as done, with no ticket, and puts its issue at done', async () => {
    const ending = aPipeline({
      delivery: MERGED_DELIVERY,
      upstream: {
        start: 'audit',
        steps: {
          audit: { prompt: 'Do the step.', onPass: 'report' },
          report: { prompt: 'Do the step.', onPass: 'DONE' },
        },
      },
    })
    const actor = createActor(createFeatureMachine(ending, { runner: fakeRunner().runner }), {
      input: {
        actorId: new ActorId(id.FEATURE),
        naming: DEFAULT_BRANCH_NAMING,
        pipeline: ending,
        trackerKey: 'DATA-12',
      },
    }).start()
    await waitFor(actor, (s) => s.status === 'done', { timeout: 2000 })

    const view = featureView(id.FEATURE, actor.getSnapshot())
    expect(view).toEqual({ feature: id.FEATURE, trackerKey: 'DATA-12', upstream: { state: 'done' }, tickets: [] })
    expect(trackerEvents(view)).toEqual([{ trackerKey: 'DATA-12', event: 'done' }])
  })
})
