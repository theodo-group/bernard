import { aFinishedWork, aStartedWork, type WorkOverride } from '@bernard/testing/trace'
import { describe, expect, it } from 'vitest'
import { at, build, ms, named, parentOf } from './fixtures.ts'

const request = (attempt: number) => ({
  feature: '7',
  step: 'implement',
  skill: 'implement',
  handoff: 'implement',
  attempt,
  branch: 'feat/7',
  baseBranch: 'main',
  ticket: '01',
})

const session = (attempt: number, { start, end }: { start: string; end: string }) => [
  {
    at: `2026-11-01T${start}.000Z`,
    type: 'step.start',
    where: 'local-01',
    attemptId: `local-01/01-implement-${attempt}`,
    supervisor: 'none',
    step: 'implement',
    ticket: '01',
    attempt,
    request: request(attempt),
  },
  {
    at: `2026-11-01T${end}.000Z`,
    type: 'step.end',
    where: 'local-01',
    step: 'implement',
    ticket: '01',
    attempt,
    request: request(attempt),
    outcome: { result: attempt === 1 ? 'failed' : 'passed', openQuestions: [] },
  },
]

const work = (override: WorkOverride & { times: [string, string, string] }) => {
  const [queued, started, ended] = override.times
  return aFinishedWork({
    where: 'local-01',
    ...override,
    queuedAt: `2026-11-01T${queued}.000Z`,
    startedAt: `2026-11-01T${started}.000Z`,
    endedAt: `2026-11-01T${ended}.000Z`,
  })
}

const lines = (events: { at: string }[]) => [
  JSON.stringify({ at: '2026-11-01T10:00:00.000Z', type: 'run.pipeline', pipelineName: 'default', pipeline: {} }),
  ...events.toSorted((a, b) => a.at.localeCompare(b.at)).map((event) => JSON.stringify(event)),
]

const moved = (time: string) => ({
  at: `2026-11-01T${time}.000Z`,
  type: 'state',
  actor: 'ticket-01',
  paths: 'implement',
  view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
})

const end = { at: '2026-11-01T10:10:00.000Z', type: 'run.end', status: 'done', waiting: [], done: ['01'] }

describe('the orchestrator’s work as spans', () => {
  const spans = build(
    lines([
      ...work({ workId: 'local-01/1-prepare', kind: 'prepare', times: ['10:00:04', '10:00:04', '10:00:05'] }),
      moved('10:00:05'),
      ...work({ workId: 'local-01/2-checkpoint', kind: 'checkpoint', times: ['10:00:06', '10:00:06', '10:00:07'] }),
      ...work({ workId: 'local-01/3-prepare', kind: 'prepare', times: ['10:00:07', '10:00:07', '10:00:08'] }),
      ...session(1, { start: '10:00:10', end: '10:03:10' }),
      ...work({ workId: 'local-01/4-record', kind: 'record', times: ['10:03:11', '10:03:11', '10:03:12'] }),
      ...work({ workId: 'local-01/5-push', kind: 'push', times: ['10:03:12', '10:03:50', '10:03:55'] }),
      ...work({ workId: 'local-01/6-prepare', kind: 'prepare', times: ['10:03:30', '10:03:55', '10:03:56'] }),
      ...session(2, { start: '10:04:00', end: '10:05:00' }),
      ...work({
        workId: 'local/7-land',
        where: 'local',
        kind: 'land',
        ticket: undefined,
        times: ['10:05:10', '10:05:10', '10:05:20'],
      }),
      end,
    ]),
  ).ended()
  const step = named(spans, { name: 'step implement' })
  const first = named(spans, { name: 'attempt 1', parent: step })
  const second = named(spans, { name: 'attempt 2', parent: step })

  it('puts the work before a session under its attempt, from the time it joined the queue', () => {
    const checkpoint = named(spans, { name: 'work checkpoint' })
    expect(parentOf(spans, checkpoint)).toBe(first)
    expect(ms(checkpoint.startTime)).toBe(at('10:00:06'))
    expect(checkpoint.attributes).toMatchObject({
      'bernard.work.kind': 'checkpoint',
      'bernard.environment': 'local-01',
      'bernard.ticket': '01',
    })
  })

  it('puts the work after a session under the attempt it followed, a background push included', () => {
    const push = named(spans, { name: 'work push' })
    expect(parentOf(spans, named(spans, { name: 'work record' }))).toBe(first)
    expect(parentOf(spans, push)).toBe(first)
    expect(push.attributes).toMatchObject({ 'bernard.work.queued_ms': 38_000 })
    expect(push.events.map(({ name, time }) => [name, ms(time)])).toEqual([['start', at('10:03:50')]])
    expect(ms(push.endTime)).toBe(at('10:03:55'))
  })

  it('puts every prepare before a session under its attempt, and the next session’s under the next', () => {
    const prepares = spans.filter((span) => span.name === 'work prepare')
    expect(prepares.map((span) => parentOf(spans, span))).toEqual([first, first, second])
  })

  it('puts a ticket’s landing under the run', () => {
    expect(parentOf(spans, named(spans, { name: 'work land' }))?.name).toBe('run 7')
  })
})

describe('a piece of the orchestrator’s work that does not end ok', () => {
  it.each([
    { when: 'fails', override: { error: 'git in local-01 failed: token sk-secret-123' }, message: 'failed' },
    {
      when: 'times out',
      override: { error: 'git in local-01 timed out after 5 min', timedOut: true as const },
      message: 'timed out',
    },
  ])('is an error when it $when, without its message', ({ override, message }) => {
    const spans = build(lines([...work({ ...override, kind: 'push', times: ['10:00:01', '10:00:01', '10:00:02'] })]))
    spans.builder.end('failed')
    const push = named(spans.ended(), { name: 'work push' })

    expect(push.status).toEqual({ code: 2, message })
    expect(push.attributes).toMatchObject({ 'bernard.error': true })
    expect(JSON.stringify(push.attributes)).not.toContain('sk-secret')
  })

  it('is under the run when no session follows its prepare', () => {
    const spans = build(lines([...aFinishedWork({ kind: 'prepare' }), end])).ended()

    expect(parentOf(spans, named(spans, { name: 'work prepare' }))?.name).toBe('run 7')
  })

  it('is interrupted when the run ends while it runs', () => {
    const spans = build(lines([...aStartedWork({ kind: 'scope-check' }), end])).ended()
    const check = named(spans, { name: 'work scope-check' })

    expect(check.status).toEqual({ code: 2, message: 'interrupted' })
    expect(ms(check.endTime)).toBe(at('10:10:00'))
    expect(parentOf(spans, check)?.name).toBe('run 7')
  })
})
