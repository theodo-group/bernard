import { describe, expect, it } from 'vitest'
import { at, build, fixture, ms, named, setup } from './fixtures.ts'

describe.each(['interrupted', 'failed'] as const)('a run ended as %s', (reason) => {
  const lines = fixture('straight')
  const upTo = lines.slice(
    0,
    lines.findIndex((line) => line.includes('"ticket":"01"') && line.includes('step.end')),
  )
  const { builder, ended } = (() => {
    const spans = build(upTo)
    spans.builder.end(reason)
    return spans
  })()
  const spans = ended()

  it('ends every open span as an error, at the last line', () => {
    const last = at('10:02:03')
    for (const name of ['run 7', 'feature 7', 'ticket 01', 'step implement']) {
      const span = named(spans, { name })
      expect(span.status, name).toEqual({ code: 2, message: reason })
      expect(ms(span.endTime), name).toBe(last)
    }
    const attempt = named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step implement' }) })
    expect(attempt.status).toEqual({ code: 2, message: reason })
    expect(ms(attempt.endTime)).toBe(last)
    expect(named(spans, { name: 'run 7' }).attributes).toMatchObject({ 'bernard.status': reason })
  })

  it('leaves a run that has ended alone', () => {
    const count = spans.length
    builder.end('failed')
    builder.feed(lines.at(-1) ?? '')
    expect(ended()).toHaveLength(count)
  })
})

describe('a line the builder does not understand', () => {
  it.each([
    ['not JSON', 'not json'],
    ['a JSON scalar', '42'],
    ['without a type', '{"at":"2026-11-01T10:00:00.000Z"}'],
    ['without a time', '{"type":"run.pipeline"}'],
    ['at an invalid time', '{"at":"yesterday","type":"run.pipeline"}'],
    ['of an unknown type', '{"at":"2026-11-01T10:00:00.000Z","type":"cosmic.ray"}'],
  ])('is skipped when it is %s', (_, line) => {
    const { builder, ended, open } = setup()
    expect(() => builder.feed(line)).not.toThrow()
    builder.end('failed')
    expect(open()).toEqual([])
    expect(
      ended()
        .map((span) => span.name)
        .sort(),
    ).toEqual(['feature 7', 'run 7'])
  })

  it('does not stop the lines after an unknown one', () => {
    const lines = fixture('straight')
    const { ended } = build([
      lines[0] ?? '',
      '{"at":"2026-11-01T10:00:00.500Z","type":"cosmic.ray"}',
      'oops',
      ...lines.slice(1),
    ])
    expect(ended()).toHaveLength(build(lines).ended().length)
  })
})
