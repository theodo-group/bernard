import { ActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aFeature, aLinearUpstream, aPipeline, MERGED_DELIVERY } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { snapshotWhen } from '@bernard/testing/waits'
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { createFeatureMachine } from '#orchestrator/feature/feature.ts'
import { FeatureView } from '#orchestrator/status/feature-view.ts'
import { at, oneTicket, startRecorded, ticketAt } from './helpers.ts'

const pipeline = aPipeline({ upstream: aLinearUpstream('plan') })

describe('the view of a feature', () => {
  it('shows a running upstream step as running, never as left', async () => {
    const { runner } = fakeRunner({ plan: ['hang'] })
    const run = await startRecorded(pipeline, { runner, records: fakeRecords() })
    await at(run, 'plan')

    expect(run.view().upstream).toMatchObject({
      state: 'running',
      step: 'plan',
    })
    run.stop()
  })

  it('shows a running ticket as running, never as left', async () => {
    const { runner } = fakeRunner({ ...oneTicket, [`${id.FIRST_TICKET}:implement`]: ['hang'] })
    const run = await startRecorded(pipeline, { runner, records: fakeRecords() })
    await ticketAt(run, { ticket: id.FIRST_TICKET, path: 'implement' })

    const view = run.view()
    expect(view.tickets).toHaveLength(1)
    expect(view.tickets[0]).toMatchObject({ ticket: id.FIRST_TICKET, state: 'running', step: 'implement' })
    run.stop()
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
    await snapshotWhen(actor, (s) => s.status === 'done')

    const view = FeatureView.of(actor.getSnapshot())
    expect(view).toEqual(aFeature({ feature: id.FEATURE }))
    expect(view.trackerEvents()).toEqual([{ trackerKey: 'DATA-12', event: 'done' }])
  })
})
