import { describe, expect, it } from 'vitest'
import { at, build, fixture, ms, named } from './fixtures.ts'

describe('gates and a stalled run', () => {
  const spans = build(fixture('gates')).ended()
  const ticket = named(spans, { name: 'ticket 01' })

  it('names the step a gate decided autonomously, which runs no attempt', () => {
    const gate = named(spans, { name: 'step review-gate', parent: ticket })
    expect(gate.attributes).toMatchObject({
      'bernard.gate.decision': 'autonomous',
      'bernard.gate.decision.kind': 'auto-approval',
    })
    expect(gate.attributes).not.toHaveProperty('bernard.attempts')
    expect([ms(gate.startTime), ms(gate.endTime)]).toEqual([at('10:01:06'), at('10:01:06')])
  })

  it('names the step a human decided', () => {
    const gate = named(spans, { name: 'step merge-gate', parent: ticket })
    expect(gate.attributes).toMatchObject({ 'bernard.gate.decision': 'human' })
    expect(gate.events.map((event) => event.name)).toEqual(['human', 'tracker', 'state'])
  })

  it('puts a human event with no step on the feature', () => {
    const feature = named(spans, { name: 'feature 7' })
    expect(feature.attributes).toMatchObject({ 'bernard.human_event': 'retry' })
  })

  it('puts a human retry on the ticket, not as a decision of the step it landed on', () => {
    const lines = fixture('gates')
    const retry = JSON.stringify({
      at: '2026-11-01T10:01:10.500Z',
      type: 'human',
      ticket: '01',
      step: 'implement',
      event: 'retry',
    })
    const withRetry = build([...lines.slice(0, -1), retry, ...lines.slice(-1)]).ended()
    const onTicket = named(withRetry, { name: 'ticket 01' })
    expect(onTicket.attributes).toMatchObject({ 'bernard.human_event': 'retry' })
    expect(named(withRetry, { name: 'step implement', parent: onTicket }).attributes).not.toHaveProperty(
      'bernard.gate.decision',
    )
  })

  it('records a tracker move on the ticket that follows the issue', () => {
    const gate = named(spans, { name: 'step merge-gate', parent: ticket })
    expect(gate.events[1]?.attributes).toEqual({
      'bernard.tracker_key': 'DATA-1',
      'bernard.tracker.event': 'ticket.started',
      'bernard.tracker.status': 'In progress',
    })
  })

  it('ends a ticket still open with the stalled run, which is an error', () => {
    const run = named(spans, { name: 'run 7' })
    expect(run.status.code).toBe(2)
    expect(run.attributes).toMatchObject({ 'bernard.status': 'stalled' })
    expect(ms(ticket.endTime)).toBe(at('10:01:11'))
    expect(ticket.status.code).toBe(0)
  })

  it('records an issue created for a ticket not started yet on the feature, a failed create flagged as an error', () => {
    const lines = fixture('gates')
    const created = [
      { at: '2026-11-01T10:01:10.500Z', type: 'tracker.create', ticket: '02', trackerKey: 'EXP-5' },
      { at: '2026-11-01T10:01:10.600Z', type: 'tracker.create', ticket: '03', error: 'refused' },
    ].map((event) => JSON.stringify(event))
    const spans = build([...lines.slice(0, -1), ...created, ...lines.slice(-1)]).ended()
    const events = named(spans, { name: 'feature 7' }).events.filter((event) => event.name === 'tracker.create')
    expect(events.map((event) => event.attributes)).toEqual([
      { 'bernard.ticket': '02', 'bernard.tracker_key': 'EXP-5' },
      { 'bernard.ticket': '03', 'bernard.error': true },
    ])
  })

  it('records an issue created for a ticket already started on the ticket’s innermost span', () => {
    const lines = fixture('gates')
    const created = JSON.stringify({
      at: '2026-11-01T10:01:10.500Z',
      type: 'tracker.create',
      ticket: '01',
      trackerKey: 'EXP-5',
    })
    const spans = build([...lines.slice(0, -1), created, ...lines.slice(-1)]).ended()
    const onTicket = (name: string) =>
      named(spans, { name, parent: named(spans, { name: 'ticket 01' }) }).events.map((event) => event.name)
    expect(named(spans, { name: 'feature 7' }).events.map((event) => event.name)).not.toContain('tracker.create')
    expect(onTicket('step merge-gate')).toContain('tracker.create')
  })
})
