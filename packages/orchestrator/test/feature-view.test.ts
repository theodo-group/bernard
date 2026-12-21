import { fakeRecords, fakeRunner } from '@bernard/testing/doubles'
import { aLinearUpstream, aPipeline } from '@bernard/testing/feature'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { featureView } from '#orchestrator/status.ts'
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
})
