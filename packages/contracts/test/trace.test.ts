import { describe, expect, it } from 'vitest'
import { parseTraceLine } from '#contracts/record/trace.ts'

const request = {
  feature: '7',
  step: 'lint',
  command: 'pnpm lint',
  timeout: 120_000,
  attempt: 1,
  branch: 'ticket/7-01',
  baseBranch: 'feat/7',
  ticket: '01',
}

describe('the trace of a command step', () => {
  it('parses its start, which holds a command request and no model', () => {
    const event = parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:00.000Z',
        type: 'step.start',
        where: 'local',
        attemptId: 'local/01-lint-1',
        step: 'lint',
        ticket: '01',
        attempt: 1,
        request,
        supervisor: 'none',
      }),
    )
    expect(event).toMatchObject({ type: 'step.start', request: { command: 'pnpm lint', timeout: 120_000 } })
    expect(event && 'model' in event ? event.model : undefined).toBeUndefined()
  })

  it('parses its end, with its exit code and a handoff of any shape', () => {
    const event = parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:05.000Z',
        type: 'step.end',
        where: 'local',
        step: 'lint',
        ticket: '01',
        attempt: 1,
        request,
        outcome: { result: 'failed', failureClass: 'default', decisions: [] },
        handoff: { errors: 3, files: ['a.ts'] },
        usage: { durationMs: 5000 },
        exitCode: 1,
      }),
    )
    expect(event).toMatchObject({ type: 'step.end', exitCode: 1, handoff: { errors: 3, files: ['a.ts'] } })
  })

  const end = (usage: object) =>
    parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:05.000Z',
        type: 'step.end',
        where: 'local',
        step: 'lint',
        attempt: 1,
        request,
        outcome: { result: 'passed', decisions: [] },
        usage,
        exitCode: 0,
      }),
    )
  const measured = {
    durationMs: 5000,
    cpuMs: 3120,
    peakMemoryBytes: 104_857_600,
    machine: { runner: 'local', platform: 'linux', method: 'pss-smaps' },
  }

  it('parses its end with the machine usage of the attempt, as a line recorded before it was measured parses without', () => {
    expect(end(measured)).toMatchObject({ type: 'step.end', usage: measured })
    expect(end({ durationMs: 5000 })).toMatchObject({ type: 'step.end', usage: { durationMs: 5000 } })
  })

  it.each([
    ['runner', 'docker'],
    ['platform', 'freebsd'],
  ])('refuses the end of a step whose machine has an unknown %s', (field, value) => {
    expect(end({ ...measured, machine: { ...measured.machine, [field]: value } })).toBeUndefined()
  })

  it('refuses a handoff that is not an object', () => {
    const end = (handoff: unknown) =>
      parseTraceLine(
        JSON.stringify({
          at: '2026-11-01T10:00:05.000Z',
          type: 'step.end',
          where: 'local',
          step: 'lint',
          attempt: 1,
          request,
          handoff,
        }),
      )
    expect(end({})).toMatchObject({ type: 'step.end', handoff: {} })
    expect(end('3 errors')).toBeUndefined()
    expect(end([1])).toBeUndefined()
  })

  it('still parses the end of a step a past run ran by its skill, which has no exit code', () => {
    const event = parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:05.000Z',
        type: 'step.end',
        where: 'local',
        step: 'implement',
        attempt: 1,
        request: {
          ...request,
          step: 'implement',
          skill: 'implement',
          handoff: 'implement',
          command: undefined,
          timeout: undefined,
        },
        outcome: { result: 'passed', decisions: [] },
      }),
    )
    expect(event).toMatchObject({ type: 'step.end', request: { step: 'implement', handoff: 'implement' } })
    expect(event && 'exitCode' in event ? event.exitCode : undefined).toBeUndefined()
  })

  it('parses the end of an agent step, with the params of its prompt and the names of its subagents', () => {
    const agentRequest = {
      ...request,
      step: 'code-review',
      graph: 'ticket',
      prompt: { params: { strict: true } },
      subagents: ['review-quality'],
      handoff: 'code-review',
      command: undefined,
      timeout: undefined,
    }
    const event = parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:05.000Z',
        type: 'step.end',
        where: 'local',
        step: 'code-review',
        attempt: 1,
        request: agentRequest,
        outcome: { result: 'passed', decisions: [] },
      }),
    )
    expect(event).toMatchObject({
      type: 'step.end',
      request: { graph: 'ticket', prompt: { params: { strict: true } }, subagents: ['review-quality'] },
    })
  })
})

describe('the request of a ticket’s step', () => {
  it('keeps the folder of the tickets handoff copied into the ticket’s working copy', () => {
    const event = parseTraceLine(
      JSON.stringify({
        at: '2026-11-01T10:00:00.000Z',
        type: 'step.start',
        where: 'local',
        attemptId: 'local/01-lint-1',
        step: 'lint',
        ticket: '01',
        attempt: 1,
        request: { ...request, ticketsHandoffDir: 'docs/features/7/.pipeline/feature/tickets-2' },
        supervisor: 'none',
      }),
    )
    expect(event).toMatchObject({
      type: 'step.start',
      request: { ticketsHandoffDir: 'docs/features/7/.pipeline/feature/tickets-2' },
    })
  })
})

describe('the trace of a run’s pipeline', () => {
  const pipeline = (type: string) =>
    JSON.stringify({
      at: '2026-11-01T10:00:00.000Z',
      type,
      pipelineName: 'default',
      feature: '7',
      resumed: true,
      pipeline: { baseBranch: 'main' },
      harness: 'claude-code',
    })

  it('parses run.pipeline with the pipeline’s name, the pipeline and the harness', () => {
    expect(parseTraceLine(pipeline('run.pipeline'))).toMatchObject({
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: expect.objectContaining({ baseBranch: 'main' }),
      harness: 'claude-code',
    })
  })

  it('reads the recorded pipeline of a past run whose ticket graph ended on ready-for-review, which a load now refuses', () => {
    const ready = { segment: 'ready-for-review', exits: { ready: 'DONE' } }
    const ticket = {
      start: 'implement',
      steps: { implement: { prompt: 'Do the step.', onPass: 'ready-for-review' }, 'ready-for-review': ready },
    }
    const line = JSON.stringify({
      at: '2026-11-01T10:00:00.000Z',
      type: 'run.pipeline',
      pipelineName: 'default',
      pipeline: { delivery: { graphs: { ticket } } },
    })
    const event = parseTraceLine(line)
    expect(event).toMatchObject({ type: 'run.pipeline', pipeline: undefined })
    expect(
      event?.type === 'run.pipeline' && 'recorded' in event && event.recorded.delivery.graphs.ticket,
    ).toMatchObject({
      start: 'implement',
      steps: {
        implement: { onPass: 'ready-for-review' },
        'ready-for-review': { segment: 'ready-for-review', exits: { ready: 'DONE' } },
      },
    })
  })

  it('reads run.start, which opened a run in v0.1.0 and v0.1.1, as run.pipeline', () => {
    expect(parseTraceLine(pipeline('run.start'))).toMatchObject({
      type: 'run.pipeline',
      pipelineName: 'default',
      harness: 'claude-code',
    })
  })
})
