import { describe, expect, it } from 'vitest'
import { build, named } from './fixtures.ts'

const PIPELINE =
  '{"at":"2026-11-01T10:00:00.000Z","type":"run.pipeline","pipelineName":"default","pipeline":{},"harness":"claude-code"}'

const END = '{"at":"2026-11-01T10:00:03.000Z","type":"run.end","status":"done","waiting":[],"done":[]}'

const state = (actor: string) => JSON.stringify({ at: '2026-11-01T10:00:01.000Z', type: 'state', actor, paths: 'plan' })

const decision = (actor: string) =>
  JSON.stringify({
    at: '2026-11-01T10:00:02.000Z',
    type: 'decision',
    actor,
    decision: { step: 'plan-gate', kind: 'auto-approval', detail: 'approved' },
  })

const ticketSpans = (spans: ReturnType<ReturnType<typeof build>['ended']>) =>
  spans.filter((span) => span.name.startsWith('ticket'))

describe("the actor in a trace's state and decision lines", () => {
  it.each(['feature', 'runStep'])("puts the state of %j, which is no ticket's, on the feature", (actor) => {
    const spans = build([PIPELINE, state(actor), END]).ended()
    const feature = named(spans, { name: 'feature 7' })
    expect(feature.events.map((event) => event.attributes)).toEqual([{ actor, paths: 'plan' }])
    expect(ticketSpans(spans)).toEqual([])
  })

  it('puts the state of a ticket-<id> actor on the ticket it names', () => {
    const spans = build([PIPELINE, state('ticket-02'), END]).ended()
    const ticket = named(spans, { name: 'ticket 02', parent: named(spans, { name: 'feature 7' }) })
    expect(ticket.events.map((event) => event.attributes)).toEqual([{ actor: 'ticket-02', paths: 'plan' }])
  })

  it('puts the state of a ticket-<id> actor whose id is no kebab-case on the ticket it names, as before', () => {
    const spans = build([PIPELINE, state('ticket-Not Kebab'), END]).ended()
    const ticket = named(spans, { name: 'ticket Not Kebab', parent: named(spans, { name: 'feature 7' }) })
    expect(ticket.events.map((event) => event.attributes)).toEqual([{ actor: 'ticket-Not Kebab', paths: 'plan' }])
  })

  it("puts a decision of an actor that is no ticket's, naming no ticket, on the feature's step", () => {
    const spans = build([PIPELINE, decision('feature'), END]).ended()
    const gate = named(spans, { name: 'step plan-gate', parent: named(spans, { name: 'feature 7' }) })
    expect(gate.attributes).toMatchObject({ 'bernard.gate.decision': 'autonomous' })
    expect(ticketSpans(spans)).toEqual([])
  })

  it('puts a decision naming no ticket on the step of the ticket its actor runs', () => {
    const spans = build([PIPELINE, decision('ticket-02'), END]).ended()
    const gate = named(spans, { name: 'step plan-gate', parent: named(spans, { name: 'ticket 02' }) })
    expect(gate.attributes).toMatchObject({ 'bernard.gate.decision': 'autonomous' })
  })

  it('puts a decision naming no ticket on the step of the ticket its actor names, even no kebab-case, as before', () => {
    const spans = build([PIPELINE, decision('ticket-Not Kebab'), END]).ended()
    const gate = named(spans, { name: 'step plan-gate', parent: named(spans, { name: 'ticket Not Kebab' }) })
    expect(gate.attributes).toMatchObject({ 'bernard.gate.decision': 'autonomous' })
  })
})
