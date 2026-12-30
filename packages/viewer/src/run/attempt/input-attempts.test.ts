import { AttemptId, StepId, TicketId } from '@bernard/contracts/ids'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { aPipeline } from '@bernard/testing/feature'
import { describe, expect, it } from 'vitest'
import { type Attempt, attemptKey, deriveRun, type RunView } from '#viewer/src/run/derive.ts'
import { inputAttempts } from './input-attempts.ts'

const FEATURE_LANE = { ticket: undefined }

const clock = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`

function anAttempt(step: string, override: Partial<Omit<Attempt, 'ticket'>> & { ticket?: string | undefined } = {}) {
  const { ticket, ...rest } = { ticket: '01', ...override }
  const attempt = rest.attempt ?? 1
  return {
    run: 'r',
    id: AttemptId.parse(`${ticket === undefined ? 'feature' : `ticket-${ticket}`}/${step}-${attempt}`),
    step,
    attempt,
    where: 'w',
    startedAt: clock(0),
    endedAt: clock(1),
    status: 'passed',
    handoff: { summary: step },
    rejoined: false,
    ...rest,
    ticket: ticket === undefined ? undefined : TicketId.parse(ticket),
  } satisfies Attempt
}

function inputsOfLast(attempts: Attempt[], view: Partial<RunView> = {}) {
  const last = attempts.at(-1)
  if (last === undefined) {
    throw new Error('expected an attempt')
  }
  return inputAttempts({ ...deriveRun([]), ...view, attempts }, last).map(attemptKey)
}

const failure = (step: string) => ({ step: { id: StepId.parse(step), attempt: 1 } })

const at = (from: number, to?: number) => ({
  startedAt: clock(from),
  endedAt: to === undefined ? undefined : clock(to),
})

describe('the input handoffs of an attempt', () => {
  it('are the handoff of the step before it in its ticket, not of another ticket', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('implement', { ticket: '02', ...at(1, 2) }),
        anAttempt('validate', at(2)),
      ]),
    ).toEqual(['r/ticket-01/implement-1'])
  })

  it('are those of every failed attempt that sent the work to it, by number, and not of the latest attempt', () => {
    expect(
      inputsOfLast([
        anAttempt('validate', { status: 'failed', ...at(0, 1) }),
        anAttempt('code-review', { status: 'failed', ...at(0, 1) }),
        anAttempt('validate', { attempt: 2, status: 'failed', ...at(2, 3) }),
        anAttempt('implement', { attempt: 2, failures: [failure('validate'), failure('code-review')], ...at(4) }),
      ]),
    ).toEqual(['r/ticket-01/validate-1', 'r/ticket-01/code-review-1'])
  })

  it('are none when the failed attempt that sent the work to it handed off nothing', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('checks', { status: 'failed', handoff: {}, ...at(1, 2) }),
        anAttempt('implement', { attempt: 2, failures: [failure('checks')], ...at(3) }),
      ]),
    ).toEqual([])
  })

  it('are those of the resumed run, whose attempts bear the same numbers', () => {
    expect(
      inputsOfLast([
        anAttempt('validate', { run: 'old', status: 'failed', ...at(0, 1) }),
        anAttempt('validate', { status: 'failed', ...at(2, 3) }),
        anAttempt('implement', { failures: [failure('validate')], ...at(4) }),
      ]),
    ).toEqual(['r/ticket-01/validate-1'])
  })

  it('skip a crash and a command that handed off nothing', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('checks', { handoff: {}, ...at(1, 2) }),
        anAttempt('validate', { status: 'crashed', handoff: undefined, ...at(2, 3) }),
        anAttempt('validate', { attempt: 2, ...at(4) }),
      ]),
    ).toEqual(['r/ticket-01/implement-1'])
  })

  it('leave out an attempt that ended after it started', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('validate', at(1, 5)),
        anAttempt('code-review', at(2)),
      ]),
    ).toEqual(['r/ticket-01/implement-1'])
  })

  it('are none when the view lacks the failed attempt that sent the work to it', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('implement', { attempt: 2, failures: [failure('validate')], ...at(2) }),
      ]),
    ).toEqual([])
  })

  it('are the previous attempt of its own step when a human sent it back', () => {
    expect(
      inputsOfLast([
        anAttempt('plan', { ...FEATURE_LANE, ...at(0, 1) }),
        anAttempt('spec', { ...FEATURE_LANE, status: 'blocked', ...at(1, 2) }),
        anAttempt('spec', { ...FEATURE_LANE, attempt: 2, ...at(3) }),
      ]),
    ).toEqual(['r/feature/spec-1'])
  })

  it('are the handoff of the tickets step for the first step of a ticket', () => {
    expect(
      inputsOfLast([
        anAttempt('plan', { ...FEATURE_LANE, ...at(0, 1) }),
        anAttempt('tickets', { ...FEATURE_LANE, ...at(1, 2) }),
        anAttempt('implement', at(3)),
      ]),
    ).toEqual(['r/feature/tickets-1'])
  })

  it('are none for the first step of a feature', () => {
    expect(inputsOfLast([anAttempt('research', { ...FEATURE_LANE, ...at(0) })])).toEqual([])
  })

  it('of a lane leave out a sibling lane that ended before it was retried', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('validate', { laneOf: 'review', status: 'crashed', handoff: undefined, ...at(1, 2) }),
        anAttempt('code-review', { laneOf: 'review', ...at(1, 3) }),
        anAttempt('validate', { laneOf: 'review', attempt: 2, ...at(4) }),
      ]),
    ).toEqual(['r/ticket-01/implement-1'])
  })

  it('after a parallel step are the latest handoff of each lane', () => {
    expect(
      inputsOfLast([
        anAttempt('implement', at(0, 1)),
        anAttempt('validate', { laneOf: 'review', ...at(1, 2) }),
        anAttempt('code-review', { laneOf: 'review', status: 'failed', ...at(1, 3) }),
        anAttempt('code-review', { laneOf: 'review', attempt: 2, ...at(4, 5) }),
        anAttempt('describe', at(6)),
      ]),
    ).toEqual(['r/ticket-01/validate-1', 'r/ticket-01/code-review-2'])
  })

  describe('of a lane of several steps', () => {
    const pipeline = aPipeline({
      delivery: {
        segments: {
          check: {
            start: 'lint',
            exits: ['ok'],
            steps: { lint: { prompt: 'lint', onPass: 'judge' }, judge: { prompt: 'judge', onPass: 'ok' } },
          },
        },
        graphs: {
          ticket: {
            start: 'implement',
            steps: {
              implement: { prompt: 'implement', onPass: 'review' },
              review: { parallel: ['check', 'code-review'], onPass: 'describe', onFail: 'implement' },
              check: { segment: 'check', exits: { ok: 'review' } },
              'code-review': { prompt: 'code-review' },
              describe: { prompt: 'describe', onPass: 'report' },
              report: { prompt: 'report', onPass: 'DONE' },
            },
          },
        },
      },
    })
    const start = parseTraceLine(
      JSON.stringify({ type: 'run.pipeline', at: clock(0), pipelineName: 'feature', pipeline }),
    )
    const view: Partial<RunView> = {
      start: start?.type === 'run.pipeline' ? start : undefined,
      tickets: [{ id: TicketId.parse('01'), dependsOn: [] }],
    }

    const lane = (override: { ticket?: undefined } = {}) => [
      anAttempt('implement', { ...override, ...at(0, 1) }),
      anAttempt('check--lint', { ...override, laneOf: 'review', ...at(1, 2) }),
      anAttempt('code-review', { ...override, laneOf: 'review', ...at(1, 2) }),
      anAttempt('check--judge', { ...override, laneOf: 'review', ...at(3, 4) }),
    ]

    it('are the step before it in the lane', () => {
      expect(inputsOfLast(lane(), view)).toEqual(['r/ticket-01/check--lint-1'])
    })

    it('are only the last step of each lane after the join', () => {
      expect(inputsOfLast([...lane(), anAttempt('describe', at(5))], view)).toEqual([
        'r/ticket-01/check--judge-1',
        'r/ticket-01/code-review-1',
      ])
    })

    it('are the step before it in a lane of the feature', () => {
      const { delivery } = pipeline
      const upstream = delivery.graphs['ticket']
      if (upstream === undefined || view.start === undefined) {
        throw new Error('expected a ticket graph and a start')
      }
      const start = { ...view.start, pipeline: { ...pipeline, upstream } }
      expect(inputsOfLast(lane(FEATURE_LANE), { start })).toEqual(['r/feature/check--lint-1'])
    })
  })
})
