import { describe, expect, it } from 'vitest'
import { at, build, fixture, IDENTITY, ms, named, parentOf, setup } from './fixtures.ts'

describe('a straight run', () => {
  const { ended } = build(fixture('straight'))
  const spans = ended()

  it('is one trace', () => {
    expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(1)
    expect(spans).toHaveLength(12)
  })

  it('chains run, feature, ticket, step and attempt for each ticket', () => {
    const run = named(spans, { name: 'run 7' })
    expect(run.parentSpanContext).toBeUndefined()
    const feature = named(spans, { name: 'feature 7', parent: run })
    const ticket1 = named(spans, { name: 'ticket 01', parent: feature })
    const implement = named(spans, { name: 'step implement', parent: ticket1 })
    const attempt = named(spans, { name: 'attempt 1', parent: implement })
    expect(parentOf(spans, attempt)).toBe(implement)
    named(spans, { name: 'step validate', parent: ticket1 })
    const ticket2 = named(spans, { name: 'ticket 02', parent: feature })
    named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step implement', parent: ticket2 }) })
    named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step plan', parent: feature }) })
  })

  it('carries the attributes of the table', () => {
    const run = named(spans, { name: 'run 7' })
    const feature = named(spans, { name: 'feature 7' })
    const ticket1 = named(spans, { name: 'ticket 01', parent: feature })
    const implement = named(spans, { name: 'step implement', parent: ticket1 })
    expect(run.attributes).toEqual({
      'bernard.feature': '7',
      'bernard.command': 'run',
      'bernard.pipeline': 'default',
      'bernard.harness': 'claude-code',
      'bernard.run': 'run-1',
      'bernard.status': 'done',
    })
    expect(ticket1.attributes).toMatchObject({
      'bernard.ticket': '01',
      'bernard.tracker_key': 'DATA-1',
      'bernard.graph': 'default',
    })
    expect(implement.attributes).toMatchObject({
      'bernard.step': 'implement',
      'bernard.skill': 'implement',
      'bernard.attempts': 1,
      'bernard.outcome': 'passed',
    })
    expect(named(spans, { name: 'attempt 1', parent: implement }).attributes).toMatchObject({
      'bernard.attempt': 1,
      'bernard.step': 'implement',
      'bernard.skill': 'implement',
      'bernard.harness': 'claude-code',
      'bernard.outcome': 'passed',
      'bernard.attempt.id': 'local/01-implement-1',
    })
    expect(named(spans, { name: 'attempt 1', parent: implement }).attributes).not.toHaveProperty('bernard.step.kind')
    expect(named(spans, { name: 'attempt 1', parent: implement }).attributes).not.toHaveProperty(
      'bernard.command.exit_code',
    )
    expect(named(spans, { name: 'ticket 02' }).attributes).not.toHaveProperty('bernard.tracker_key')
  })

  it('takes the times of the lines', () => {
    const run = named(spans, { name: 'run 7' })
    expect([ms(run.startTime), ms(run.endTime)]).toEqual([at('10:00:00'), at('10:08:08')])
    const ticket1 = named(spans, { name: 'ticket 01' })
    expect([ms(ticket1.startTime), ms(ticket1.endTime)]).toEqual([at('10:02:02'), at('10:06:05')])
    const implement = named(spans, { name: 'step implement', parent: ticket1 })
    const attempt = named(spans, { name: 'attempt 1', parent: implement })
    expect([ms(attempt.startTime), ms(attempt.endTime)]).toEqual([at('10:02:03'), at('10:05:03')])
    expect([ms(implement.startTime), ms(implement.endTime)]).toEqual([at('10:02:03'), at('10:05:03')])
    const validate = named(spans, { name: 'step validate', parent: ticket1 })
    expect([ms(validate.startTime), ms(validate.endTime)]).toEqual([at('10:05:04'), at('10:06:04')])
  })

  it('keeps the state events on the innermost span of their owner', () => {
    const ticket1 = named(spans, { name: 'ticket 01' })
    expect(ticket1.events.map((event) => event.name)).toEqual(['state'])
    expect(ticket1.events[0]?.attributes).toEqual({ actor: 'ticket-01', paths: 'implement' })
    expect(ticket1.events[0]?.time).toEqual([Math.floor(at('10:02:02') / 1000), 0])
  })

  it('leaves no span in the ERROR status', () => {
    expect(spans.filter((span) => span.status.code === 2)).toEqual([])
  })
})

describe('a resumed run', () => {
  const spans = build(fixture('resumed'), {
    ...IDENTITY,
    command: 'resume',
    startedAt: '2026-11-01T10:30:00.000Z',
  }).ended()

  it('is its own trace, marked as resumed, with the steps it ran', () => {
    const run = named(spans, { name: 'run 7' })
    expect(run.attributes).toMatchObject({ 'bernard.command': 'resume' })
    named(spans, {
      name: 'attempt 1',
      parent: named(spans, { name: 'step validate', parent: named(spans, { name: 'ticket 01' }) }),
    })
    expect(spans.filter((span) => span.name.startsWith('step '))).toHaveLength(1)
  })

  it('does not share its trace ID with another run', () => {
    const other = build(fixture('straight')).ended()
    expect(named(other, { name: 'run 7' }).spanContext().traceId).not.toBe(
      named(spans, { name: 'run 7' }).spanContext().traceId,
    )
  })
})

describe('a run before its pipeline', () => {
  it('has its root and feature spans before any line is fed, from the identity', () => {
    const { builder, ended } = setup()

    builder.end('interrupted')

    const spans = ended()
    const run = named(spans, { name: 'run 7' })
    expect(run.attributes).toEqual({
      'bernard.feature': '7',
      'bernard.command': 'run',
      'bernard.run': 'run-1',
      'bernard.status': 'interrupted',
    })
    expect(named(spans, { name: 'feature 7', parent: run }).attributes).toEqual({ 'bernard.feature': '7' })
    expect([ms(run.startTime), ms(run.endTime)]).toEqual([at('10:00:00'), at('10:00:00')])
  })

  it('ends its spans as errors when the run ends before its pipeline', () => {
    const { builder, ended } = setup()

    builder.end('failed')

    for (const span of ended()) {
      expect(span.status, span.name).toEqual({ code: 2, message: 'failed' })
    }
    expect(ended()).toHaveLength(2)
  })

  it('adds the pipeline and the harness when run.pipeline comes', () => {
    const { builder, ended } = setup()

    builder.feed(
      JSON.stringify({
        at: '2026-11-01T10:00:01.000Z',
        type: 'run.pipeline',
        pipelineName: 'default',
        pipeline: {},
        harness: 'claude-code',
      }),
    )

    builder.end('failed')
    expect(named(ended(), { name: 'run 7' }).attributes).toMatchObject({
      'bernard.pipeline': 'default',
      'bernard.harness': 'claude-code',
    })
  })
})
