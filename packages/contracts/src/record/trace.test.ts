import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PipelineSchema } from '#contracts/pipeline/pipeline.ts'
import { parseTraceLine } from './trace.ts'

const line = (view?: unknown) =>
  JSON.stringify({ at: '2026-12-01T15:02:35.000Z', type: 'state', actor: 'ticket-01', paths: 'implement', view })

describe('the state event of a trace', () => {
  it.each([
    { state: 'done' },
    { state: 'not started', after: ['01'] },
    { state: 'tracking' },
    { state: 'running', step: 'implement', attempt: 2, crashes: 1, startedOn: 'retry' },
    { state: 'left', step: 'implement', attempt: 2, crashes: 1 },
    { state: 'queued', step: 'implement', attempt: 2, crashes: 1, place: 2, startedOn: 'retry' },
    { state: 'waiting', step: 'human-review', on: 'human', accepts: ['gate.approved'] },
    {
      state: 'waiting',
      step: 'implement',
      on: 'answers',
      decisions: [{ id: 'currency', question: 'Which?', choice: 'EUR', why: 'The client invoices in euros.' }],
    },
    { state: 'waiting', step: 'validate', on: 'retry', error: 'red', retrySteps: ['implement'] },
  ])('carries the view of an actor $state', (view) => {
    expect(parseTraceLine(line(view))).toMatchObject({ type: 'state', view })
  })

  it('carries a graph on the view of an actor waiting for a retry', () => {
    const view = { state: 'waiting', step: 'validate', on: 'retry', graph: 'ticket', retrySteps: ['implement'] }

    expect(parseTraceLine(line(view))).toMatchObject({ view })
  })

  it.each([
    ['with no view', undefined],
    ['whose view no longer parses', { state: 'paused' }],
  ])('keeps the paths of an actor of a state line %s', (_, view) => {
    const event = parseTraceLine(line(view))

    expect(event).toMatchObject({ type: 'state', actor: 'ticket-01', paths: 'implement' })
    expect(event).not.toHaveProperty('view', expect.anything())
  })
})

const at = '2026-11-19T10:00:00.000Z'

describe('the environment event of a trace', () => {
  it('carries the ticket and the place of an environment queued for a workspace slot', () => {
    const queued = { type: 'environment', where: 'invoices-02', action: 'queue', ticket: '02', place: 2, of: 3 }

    expect(parseTraceLine(JSON.stringify({ at, ...queued }))).toEqual({ at, ...queued })
  })

  it('reads the lines of a run written before workspaces queued, with no ticket nor place', () => {
    const lines = [
      { at, type: 'environment', where: 'invoices-01', action: 'create' },
      {
        at,
        type: 'state',
        actor: 'ticket-01',
        paths: 'implement.running',
        view: { state: 'running', step: 'implement', attempt: 1, crashes: 0 },
      },
    ]

    expect(lines.map((line) => parseTraceLine(JSON.stringify(line)))).toEqual(lines)
  })
})

const pipelineLine = (pipeline: unknown) =>
  JSON.stringify({ at, type: 'run.pipeline', pipelineName: 'default', pipeline, harness: 'claude-code' })

describe('the line that opens a past run with its pipeline', () => {
  const asAList = { upstream: [{ id: 'plan', mode: 'auto' }], delivery: { graphs: {} } }

  it('keeps the name of a pipeline that no longer parses, and its harness, without the pipeline', () => {
    const event = parseTraceLine(pipelineLine(asAList))

    expect(event).toMatchObject({ type: 'run.pipeline', pipelineName: 'default', harness: 'claude-code' })
    expect(event).toHaveProperty('pipeline', undefined)
  })

  it('reads the upstream graph of a pipeline that no longer parses, when that graph still reads', () => {
    const upstream = { start: 'plan', steps: { plan: { onPass: 'tickets' }, tickets: { onPass: 'DELIVER' } } }

    const event = parseTraceLine(pipelineLine({ ...asAList, upstream }))

    expect(event).toMatchObject({ recorded: { upstream: { start: 'plan', steps: { plan: { onPass: 'tickets' } } } } })
  })

  it.each(['block', 'decide-and-log'])(
    'reads the pipeline of a run that named its policy openQuestions %s, as its decisions policy',
    (policy) => {
      const { decisions: _, ...written } = PipelineSchema.parse({})

      const event = parseTraceLine(pipelineLine({ ...written, openQuestions: policy }))

      expect(event).toMatchObject({ type: 'run.pipeline', pipeline: { decisions: policy } })
      expect(event).not.toHaveProperty('pipeline.openQuestions')
    },
  )
})

describe('the pipeline a past run recorded', () => {
  it('keeps the params of a prompt and the names of the subagents, and reads a step that named its skill', () => {
    const delivery = {
      graphs: {
        ticket: {
          start: 'implement',
          steps: {
            implement: { skill: 'implement', onPass: 'code-review' },
            'code-review': { prompt: { params: { strict: true } }, subagents: ['review-tests'], onPass: 'DONE' },
          },
        },
      },
    }

    const event = parseTraceLine(pipelineLine({ upstream: [{ id: 'plan', mode: 'auto' }], delivery }))

    expect(event).toMatchObject({
      recorded: {
        delivery: {
          graphs: {
            ticket: {
              steps: {
                implement: { onPass: 'code-review' },
                'code-review': { prompt: { params: { strict: true } }, subagents: ['review-tests'], onPass: 'DONE' },
              },
            },
          },
        },
      },
    })
  })
})

describe('a step line of a past run', () => {
  const step = { at, where: '118-plan', step: 'tickets', attempt: 2, request: { skill: 'tickets' } }

  it('keeps the step, the attempt and the outcome of a step end whose request no longer parses', () => {
    const outcome = { result: 'passed', decisions: [] }

    const event = parseTraceLine(JSON.stringify({ ...step, type: 'step.end', outcome }))

    expect(event).toMatchObject({ type: 'step.end', step: 'tickets', attempt: 2, outcome, request: undefined })
  })

  it('reads the open questions of a step end as no decision', () => {
    const outcome = { result: 'passed', openQuestions: [{ id: 'currency', question: 'Which?' }] }

    const event = parseTraceLine(JSON.stringify({ ...step, type: 'step.end', outcome }))

    expect(event).toMatchObject({ type: 'step.end', outcome: { ...outcome, decisions: [] } })
  })

  it('reads the open questions a step logged as a decision under decide-and-log', () => {
    const decision = { step: 'plan', kind: 'open-questions', detail: 'Which currency?' }

    const event = parseTraceLine(JSON.stringify({ at, type: 'decision', actor: 'feature', decision }))

    expect(event).toEqual({ at, type: 'decision', actor: 'feature', decision })
  })

  it('keeps the paths of an actor that waited for answers to its open questions, without its view', () => {
    const view = { state: 'waiting', step: 'implement', on: 'answers', questions: [{ id: 'q1', question: 'Which?' }] }

    const event = parseTraceLine(line(view))

    expect(event).toMatchObject({ type: 'state', paths: 'implement', view: undefined })
  })

  it('keeps a step start that names no supervisor and whose request no longer parses', () => {
    const event = parseTraceLine(JSON.stringify({ ...step, type: 'step.start', attemptId: '118-plan/tickets-2' }))

    expect(event).toMatchObject({ type: 'step.start', step: 'tickets', attempt: 2, request: undefined })
  })
})

describe('a line a reader cannot place', () => {
  it.each([
    ['is not JSON', '{"at":'],
    ['has no known type', JSON.stringify({ at, type: 'run.paused' })],
  ])('is ignored when it %s', (_, text) => {
    expect(parseTraceLine(text)).toBeUndefined()
  })
})

describe('the trace of the viewer fixture', () => {
  const fixture = join(import.meta.dirname, '..', '..', '..', '..', 'fixtures', 'viewer-run')

  it('keeps every state line, and the view of the ticket that stalls at its review', () => {
    const lines = readFileSync(join(fixture, '20261104-091500', 'events.jsonl'), 'utf8')
      .split('\n')
      .filter((text) => text.includes('"type":"state"'))

    const states = lines.map(parseTraceLine)

    expect(states).not.toContain(undefined)
    expect(states.at(-1)).toMatchObject({
      actor: 'ticket-02',
      view: {
        state: 'waiting',
        step: 'human-review',
        on: 'human',
        accepts: ['gate.approved', 'gate.changesRequested'],
      },
    })
  })
})
