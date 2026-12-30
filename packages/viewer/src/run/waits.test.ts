import { DecisionId } from '@bernard/contracts/ids'
import type { Snapshot, Waiting } from '@bernard/contracts/record/snapshot'
import { describe, expect, it } from 'vitest'
import {
  answersEvent,
  canResume,
  enabledActions,
  retryEvent,
  retrySteps,
  type WaitAction,
  waitActions,
} from './waits.ts'

const decision = { id: DecisionId.parse('currency'), question: 'Which currency?', choice: 'EUR', why: 'Euros.' }

describe('the buttons of a wait', () => {
  it.each<{ name: string; waiting: Waiting | undefined; buttons: WaitAction[] }>([
    { name: 'nothing', waiting: undefined, buttons: [] },
    {
      name: 'an approval gate',
      waiting: { on: 'human', step: 'spec', accepts: ['gate.approved', 'gate.changesRequested'] },
      buttons: ['approve', 'request-changes'],
    },
    {
      name: 'a ticket gate that sends no change back',
      waiting: { on: 'human', step: 'human-review', accepts: ['gate.approved', 'pr.merged'] },
      buttons: ['approve', 'merged'],
    },
    {
      name: 'a pull-request gate',
      waiting: { on: 'human', step: 'spec', accepts: ['gate.changesRequested', 'pr.merged'] },
      buttons: ['request-changes', 'merged'],
    },
    {
      name: 'a step parked as failed',
      waiting: { on: 'retry', step: 'validate', error: 'tests red' },
      buttons: ['retry'],
    },
    {
      name: 'a ticket blocked by hand',
      waiting: { on: 'retry', step: 'implement', reason: 'wait for the design' },
      buttons: ['retry'],
    },
    {
      name: 'a step that wrote out of its scope',
      waiting: { on: 'retry', step: 'implement', error: 'out of scope', restored: ['.github/ci.yml'] },
      buttons: ['retry', 'allow'],
    },
    {
      name: 'a step parked with no restored file',
      waiting: { on: 'retry', step: 'implement', error: 'x', restored: [] },
      buttons: ['retry'],
    },
    {
      name: 'decisions',
      waiting: { on: 'answers', step: 'implement', decisions: [decision] },
      buttons: ['answer'],
    },
  ])('$name', ({ waiting, buttons }) => {
    expect(waitActions(waiting, { superseded: false, ticket: '01' })).toEqual(buttons)
  })

  it("offers no allowance to the feature's own step, which holds for no ticket", () => {
    const waiting: Waiting = { on: 'retry', step: 'spec', error: 'out of scope', restored: ['.github/ci.yml'] }
    expect(waitActions(waiting, { superseded: false, ticket: undefined })).toEqual(['retry'])
  })

  it('are none for a run a later run resumed', () => {
    expect(
      waitActions({ on: 'retry', step: 'validate', error: 'tests red' }, { superseded: true, ticket: '01' }),
    ).toEqual([])
    expect(
      waitActions({ on: 'human', step: 'spec', accepts: ['gate.approved'] }, { superseded: true, ticket: undefined }),
    ).toEqual([])
  })
})

describe('the steps a parked ticket is retried from', () => {
  const parked: Waiting = { on: 'retry', step: 'pull-request', error: 'x', retrySteps: ['implement', 'apply-review'] }

  it('are those the ticket waiting on a retry lists', () => {
    expect(retrySteps(parked, { ticket: '01' })).toEqual(['implement', 'apply-review'])
  })

  it('are none when the wait lists none', () => {
    expect(retrySteps({ on: 'retry', step: 'validate', error: 'x' }, { ticket: '01' })).toEqual([])
  })

  it('are none on a wait that is no retry', () => {
    const gate: Waiting = { on: 'human', step: 'human-review', accepts: ['gate.approved'] }
    expect(retrySteps(gate, { ticket: '01' })).toEqual([])
  })

  it('are none for a ticket that waits on nothing', () => {
    expect(retrySteps(undefined, { ticket: '01' })).toEqual([])
  })

  it("are none on the feature's own wait", () => {
    expect(retrySteps(parked, { ticket: undefined })).toEqual([])
  })

  it('send a plain retry for the button alone', () => {
    expect(retryEvent()).toEqual({ type: 'retry' })
  })

  it('send a retry from the step picked', () => {
    expect(retryEvent('apply-review')).toEqual({ type: 'retry', from: 'apply-review' })
  })
})

describe('resuming a run with no event', () => {
  const atGate: Snapshot = {
    status: 'active',
    value: 'human-review',
    context: {},
    waiting: { on: 'human', step: 'human-review', accepts: ['gate.approved'] },
  }
  const running: Snapshot = { status: 'active', value: 'implement', context: {} }

  it('is offered for a run interrupted, and one stalled with nothing waiting on a human', () => {
    expect(canResume('interrupted', { snapshots: { 'ticket-01': atGate }, superseded: false })).toBe(true)
    expect(canResume('stalled', { snapshots: { 'ticket-01': running }, superseded: false })).toBe(true)
  })

  it('is not offered for a run a later run resumed', () => {
    expect(canResume('interrupted', { snapshots: { 'ticket-01': atGate }, superseded: true })).toBe(false)
    expect(canResume('stalled', { snapshots: { 'ticket-01': running }, superseded: true })).toBe(false)
  })

  it('is not offered for a run stalled on a human, running or done', () => {
    expect(canResume('stalled', { snapshots: { 'ticket-01': atGate, 'ticket-02': running }, superseded: false })).toBe(
      false,
    )
    expect(canResume('running', { snapshots: {}, superseded: false })).toBe(false)
    expect(canResume('done', { snapshots: {}, superseded: false })).toBe(false)
  })
})

describe('the buttons of a wait a human can press', () => {
  const all: WaitAction[] = ['approve', 'request-changes', 'merged', 'retry', 'allow', 'answer']

  it('are all of them once no process drives the run', () => {
    expect(enabledActions(all, { live: false, inbox: false, busy: false })).toEqual(all)
  })

  it("are the gate's and the retry, while a process that takes answers through its inbox drives the run", () => {
    expect(enabledActions(all, { live: true, inbox: true, busy: false })).toEqual([
      'approve',
      'request-changes',
      'merged',
      'retry',
    ])
  })

  it('are none while a process that takes no answer drives the run', () => {
    expect(enabledActions(all, { live: true, inbox: false, busy: false })).toEqual([])
  })

  it('are none while an action of the feature is under way', () => {
    expect(enabledActions(all, { live: true, inbox: true, busy: true })).toEqual([])
    expect(enabledActions(all, { live: false, inbox: false, busy: true })).toEqual([])
  })
})

describe('the answers to a step waiting on its decisions', () => {
  const rounding = { id: DecisionId.parse('rounding'), question: 'Round?', choice: 'Up', why: 'The spec rounds up.' }
  const waiting = { on: 'answers' as const, step: 'implement', decisions: [decision, rounding] }

  it('confirm every choice when each answer keeps the agent’s choice', () => {
    expect(answersEvent(waiting, { currency: 'EUR', rounding: ' Up ' })).toEqual({ type: 'decisions.confirmed' })
  })

  it('confirm every choice when the answer keeps a choice with surrounding spaces', () => {
    const spaced = { ...decision, choice: 'Half up ' }
    expect(answersEvent({ ...waiting, decisions: [spaced] }, { currency: 'Half up ' })).toEqual({
      type: 'decisions.confirmed',
    })
  })

  it('send every answer when one changes a choice', () => {
    expect(answersEvent(waiting, { currency: 'USD', rounding: 'Up' })).toEqual({
      type: 'decisions.answered',
      answers: { currency: 'USD', rounding: 'Up' },
    })
  })

  it('keep the agent’s choice for a decision given no answer', () => {
    expect(answersEvent(waiting, { rounding: 'Down' })).toEqual({
      type: 'decisions.answered',
      answers: { currency: 'EUR', rounding: 'Down' },
    })
  })
})
