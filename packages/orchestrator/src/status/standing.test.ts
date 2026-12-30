import { DecisionId, TicketId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { describe, expect, it } from 'vitest'
import { type ActorView, standing } from './standing.ts'

const implement = id.defaultStep('implement')

describe('where an actor stands', () => {
  it('leaves a running step no process drives, with its fields', () => {
    const running: ActorView = { state: 'running', step: implement, attempt: 2, crashes: 1, startedOn: 'retry' }

    expect(standing(running, { driven: false })).toEqual({
      state: 'left',
      step: implement,
      attempt: 2,
      crashes: 1,
      startedOn: 'retry',
    })
  })

  it('keeps a running step a process drives', () => {
    const running: ActorView = { state: 'running', step: implement, attempt: 2, crashes: 1 }

    expect(standing(running, { driven: true })).toBe(running)
  })

  it('leaves a queued step no process drives, with its attempt and without its place', () => {
    const queued: ActorView = {
      state: 'queued',
      step: implement,
      attempt: 2,
      crashes: 1,
      place: 3,
      startedOn: 'retry',
    }

    expect(standing(queued, { driven: false })).toStrictEqual({
      state: 'left',
      step: implement,
      attempt: 2,
      crashes: 1,
      startedOn: 'retry',
    })
  })

  it('keeps a queued step a process drives', () => {
    const queued: ActorView = { state: 'queued', step: implement, attempt: 1, crashes: 0, place: 2 }

    expect(standing(queued, { driven: true })).toBe(queued)
  })

  it.each([
    { name: 'done', view: { state: 'done' } },
    { name: 'not started', view: { state: 'not started', after: [TicketId.parse('01')] } },
    { name: 'tracking', view: { state: 'tracking' } },
    { name: 'left', view: { state: 'left', step: implement, attempt: 1, crashes: 0 } },
    { name: 'waiting on a human', view: { state: 'waiting', step: implement, on: 'human', accepts: ['pr.merged'] } },
    {
      name: 'waiting on answers',
      view: {
        state: 'waiting',
        step: implement,
        on: 'answers',
        decisions: [{ id: DecisionId.parse('currency'), question: 'Which?', choice: 'EUR', why: 'Euros.' }],
      },
    },
    { name: 'waiting on a retry', view: { state: 'waiting', step: implement, on: 'retry', error: 'red' } },
  ] satisfies { name: string; view: ActorView }[])('keeps a view that is $name, driven or not', ({ view }) => {
    expect(standing(view, { driven: true })).toBe(view)
    expect(standing(view, { driven: false })).toBe(view)
  })
})
