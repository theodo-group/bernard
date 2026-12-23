import { ActorId } from '@bernard/contracts/actor-id'
import { StepId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { anAttemptRef, aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import { serialize } from './trace.ts'

describe('the end of an attempt in the trace', () => {
  const traced = (actorId: ActorId) =>
    JSON.parse(
      JSON.stringify(
        serialize({
          type: 'step.end',
          where: 'invoices-01',
          request: aStepRequest({ ref: anAttemptRef({ actorId, step: StepId.parse('implement'), attempt: 2 }) }),
          error: 'killed',
        }),
      ),
    )

  it('names the attempt by a flat step, ticket and number, on the event and in its request', () => {
    const event = traced(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET))

    expect(event).toMatchObject({
      step: 'implement',
      ticket: '01',
      attempt: 2,
      request: { feature: 'invoices', ticket: '01', step: 'implement', attempt: 2 },
    })
    expect([event, event.request].some((held) => 'ref' in held || 'actorId' in held)).toBe(false)
  })

  it("names no ticket for an attempt of the feature's own", () => {
    const event = traced(new ActorId(id.FEATURE))

    expect([event, event.request].some((held) => 'ticket' in held)).toBe(false)
  })
})
