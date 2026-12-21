import { describe, expect, it } from 'vitest'
import { at, build, fixture, idOf, ms, named, setup } from './fixtures.ts'

describe('a command attempt', () => {
  const request = {
    feature: '7',
    step: 'lint',
    command: 'pnpm lint',
    timeout: 120000,
    attempt: 1,
    branch: 'feat/7',
    baseBranch: 'main',
  }
  const lines = [
    {
      at: '2026-11-01T10:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: {},
      harness: 'claude-code',
    },
    {
      at: '2026-11-01T10:00:01.000Z',
      type: 'step.start',
      where: 'local',
      attemptId: 'local/feature-lint-1',
      step: 'lint',
      attempt: 1,
      request,
      supervisor: 'none',
    },
    {
      at: '2026-11-01T10:00:09.000Z',
      type: 'step.end',
      where: 'local',
      step: 'lint',
      attempt: 1,
      request,
      outcome: { result: 'failed', openQuestions: [] },
      usage: { durationMs: 8000 },
      exitCode: 1,
    },
    { at: '2026-11-01T10:00:10.000Z', type: 'run.end', reason: 'done' },
  ].map((event) => JSON.stringify(event))

  it('is a command, with its exit code and no skill or harness', () => {
    const attempt = named(build(lines).ended(), { name: 'attempt 1' })
    expect(attempt.attributes).toMatchObject({
      'bernard.step': 'lint',
      'bernard.step.kind': 'command',
      'bernard.command.exit_code': 1,
      'bernard.attempt.id': 'local/feature-lint-1',
      'bernard.outcome': 'failed',
    })
    expect(attempt.attributes).not.toHaveProperty('bernard.skill')
    expect(attempt.attributes).not.toHaveProperty('bernard.harness')
    expect(named(build(lines).ended(), { name: 'step lint' }).attributes).not.toHaveProperty('bernard.skill')
  })
})

describe('a retried ticket', () => {
  const spans = build(fixture('retry')).ended()
  const step = named(spans, { name: 'step implement' })

  it('has one step span for its attempts, and a span for each attempt', () => {
    expect(step.attributes).toMatchObject({ 'bernard.attempts': 3, 'bernard.outcome': 'passed' })
    expect(
      spans.filter((span) => span.name.startsWith('attempt ') && span.parentSpanContext?.spanId === idOf(step)),
    ).toHaveLength(3)
    expect([ms(step.startTime), ms(step.endTime)]).toEqual([at('10:00:10'), at('10:06:12')])
  })

  it('marks a failed attempt as an error with its outcome and failure class', () => {
    const failed = named(spans, { name: 'attempt 1', parent: step })
    expect(failed.status.code).toBe(2)
    expect(failed.attributes).toMatchObject({ 'bernard.outcome': 'failed', 'bernard.failure_class': 'lint' })
    expect(named(spans, { name: 'attempt 3', parent: step }).status.code).toBe(0)
  })

  it('marks a crashed attempt, and exports nothing of its message', () => {
    const crashed = named(spans, { name: 'attempt 2', parent: step })
    expect(crashed.status.code).toBe(2)
    expect(crashed.attributes).toMatchObject({ 'bernard.outcome': 'crashed', 'bernard.error': true })
    expect(JSON.stringify(spans.map((span) => [span.attributes, span.events, span.status]))).not.toContain('sk-secret')
  })
})

describe('a ticket in flight', () => {
  const lines = fixture('straight')
  const toFirstAttempt = lines.slice(
    0,
    lines.findIndex((line) => line.includes('"ticket":"01"') && line.includes('step.start')) + 1,
  )

  it('exports its ticket and attempt open, and ends none of them', () => {
    const { open, ended } = build(toFirstAttempt)
    const ticket = named(open(), { name: 'ticket 01' })
    const attempt = open().find((span) => span.attributes['bernard.attempt.id'] === 'local/01-implement-1')
    expect(attempt?.name).toBe('attempt 1')
    expect(ticket.attributes).toMatchObject({ 'bernard.open': true, 'bernard.ticket': '01' })
    expect(attempt?.attributes).toMatchObject({ 'bernard.open': true })
    expect(attempt?.endTime).toEqual([0, 0])
    expect(ticket.endTime).toEqual([0, 0])
    expect(
      ended().filter(
        (span) =>
          span.name === 'ticket 01' ||
          (span.name === 'attempt 1' && span.attributes['bernard.attempt.id'] === 'local/01-implement-1'),
      ),
    ).toEqual([])
    expect(open().filter((span) => span.name.startsWith('run') || span.name.startsWith('feature'))).toEqual([])
  })

  it('exports them again, with the same IDs, once they end', () => {
    const { open, ended } = build(lines)
    const ticket = named(ended(), { name: 'ticket 01' })
    expect(idOf(named(open(), { name: 'ticket 01' }))).toBe(idOf(ticket))
    expect(ticket.attributes).toMatchObject({ 'bernard.open': false })
    expect(ticket.ended).toBe(true)
  })
})

describe('the lanes of a parallel step', () => {
  const request = (step: string) => ({
    feature: '7',
    step,
    command: `pnpm ${step}`,
    timeout: 120000,
    attempt: 1,
    branch: 'feat/7',
    baseBranch: 'main',
    laneOf: 'checks',
  })
  const start = (time: string, step: string) => ({
    at: `2026-11-01T${time}.000Z`,
    type: 'step.start',
    where: 'local',
    attemptId: `local/feature-${step}-1`,
    step,
    attempt: 1,
    request: request(step),
    supervisor: 'none',
  })
  const end = (time: string, step: string) => ({
    at: `2026-11-01T${time}.000Z`,
    type: 'step.end',
    where: 'local',
    step,
    attempt: 1,
    request: request(step),
    outcome: { result: 'passed', openQuestions: [] },
    usage: { durationMs: 1000 },
    exitCode: 0,
  })
  const lines = [
    { at: '2026-11-01T10:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} },
    start('10:00:01', 'validate'),
    start('10:00:02', 'review'),
    end('10:00:05', 'validate'),
    end('10:00:09', 'review'),
    { at: '2026-11-01T10:00:10.000Z', type: 'run.end', status: 'done', waiting: [], done: [] },
  ].map((event) => JSON.stringify(event))

  it('have attempts that overlap, each naming the parallel step', () => {
    const spans = build(lines).ended()
    const validate = named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step validate' }) })
    const review = named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step review' }) })

    expect([ms(validate.startTime), ms(validate.endTime)]).toEqual([at('10:00:01'), at('10:00:05')])
    expect([ms(review.startTime), ms(review.endTime)]).toEqual([at('10:00:02'), at('10:00:09')])
    expect(validate.attributes).toMatchObject({ 'bernard.step.lane_of': 'checks', 'bernard.outcome': 'passed' })
    expect(review.attributes).toMatchObject({ 'bernard.step.lane_of': 'checks', 'bernard.outcome': 'passed' })
  })

  it('leave a step that is no lane without the attribute, and close the lanes when it starts', () => {
    const plain = { ...request('ship'), laneOf: undefined }
    const after = [
      ...lines.slice(0, 3),
      JSON.stringify({ ...start('10:00:06', 'ship'), request: plain }),
      JSON.stringify({ ...end('10:00:07', 'ship'), request: plain }),
      ...lines.slice(5),
    ]
    const spans = build(after).ended()
    const ship = named(spans, { name: 'attempt 1', parent: named(spans, { name: 'step ship' }) })

    expect(ship.attributes).not.toHaveProperty('bernard.step.lane_of')
    expect(ms(named(spans, { name: 'step review' }).endTime)).toBe(at('10:00:06'))
  })

  it('close the step that is no lane before them when the first lane starts', () => {
    const plain = { ...request('implement'), laneOf: undefined }
    const before = [
      lines[0] ?? '',
      JSON.stringify({ ...start('10:00:00', 'implement'), request: plain }),
      JSON.stringify({ ...end('10:00:01', 'implement'), request: plain }),
      JSON.stringify(start('10:00:02', 'validate')),
    ]
    const { ended, open } = build(before)

    expect(ms(named(ended(), { name: 'step implement' }).endTime)).toBe(at('10:00:01'))
    expect(open().filter((span) => span.name === 'step implement')).toEqual([])
  })

  it('end every running lane when the run is interrupted', () => {
    const { builder, ended } = setup()
    for (const line of lines.slice(0, 3)) {
      builder.feed(line)
    }
    builder.end('interrupted')
    const spans = ended()

    for (const lane of ['validate', 'review']) {
      const attempt = named(spans, { name: 'attempt 1', parent: named(spans, { name: `step ${lane}` }) })
      expect([ms(attempt.endTime), attempt.status.code]).toEqual([at('10:00:02'), 2])
    }
  })
})
