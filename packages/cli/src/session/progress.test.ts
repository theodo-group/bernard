import { AttemptId, StepId } from '@bernard/contracts/ids'
import { id } from '@bernard/testing/ids'
import { aStepRequest } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { HOSTILE } from '#cli-test/helpers/hostile-text.ts'
import { progressLine } from './progress.ts'

const request = aStepRequest({ step: id.defaultStep('validate'), attempt: 2 })
const end: RunnerEvent = {
  type: 'step.end',
  where: 'invoices-01',
  request,
  outcome: { result: 'passed', decisions: [] },
  handoff: { summary: 'All criteria met.', bundleSize: 42 },
  usage: { durationMs: 1000, costUsd: 0.5 },
}

type StepStart = Extract<RunnerEvent, { type: 'step.start' }>

function started(override: Partial<StepStart> = {}): StepStart {
  return {
    type: 'step.start',
    where: 'invoices-01',
    request,
    attemptId: AttemptId.parse('invoices-01/03-validate-2'),
    supervisor: 'none',
    ...override,
  }
}

describe('progress line', () => {
  it('prints the step’s handoff under its result line when asked', () => {
    expect(progressLine(end, true)).toBe(
      [
        'ticket 01: validate #2 passed, $0.50',
        '    {',
        '      "summary": "All criteria met.",',
        '      "bundleSize": 42',
        '    }',
      ].join('\n'),
    )
  })

  it('prints the AI credits when the harness gives no dollars, and nothing when it gives neither', () => {
    expect(progressLine({ ...end, usage: { durationMs: 1, aiCredits: 1.234 } }, false)).toBe(
      'ticket 01: validate #2 passed, 1.23 AI credits',
    )
    expect(progressLine({ ...end, usage: { durationMs: 1 } }, false)).toBe('ticket 01: validate #2 passed')
  })

  it('prints the model before the usage on the end line, and on the crash line', () => {
    expect(progressLine({ ...end, model: 'opus' }, false)).toBe('ticket 01: validate #2 passed, model opus, $0.50')
    expect(progressLine({ ...end, model: 'opus', error: 'no outcome' }, false)).toBe(
      'ticket 01: validate #2 crashed, model opus, $0.50: no outcome',
    )
  })

  it('prints the model on the start line, before the attempt', () => {
    expect(progressLine(started({ model: 'opus' }), false)).toBe(
      'ticket 01: validate #2 started in invoices-01, supervisor none, model opus, attempt invoices-01/03-validate-2',
    )
  })

  it('names the one failure that sent a step back, with its class', () => {
    expect(
      progressLine(
        started({
          request: {
            ...request,
            step: id.defaultStep('implement'),
            failures: [{ step: { id: id.defaultStep('validate'), attempt: 1 }, class: 'acceptance-gap' }],
          },
          attemptId: AttemptId.parse('invoices-01/03-implement-2'),
        }),
        false,
      ),
    ).toBe(
      'ticket 01: implement #2 started in invoices-01, sent by validate (acceptance-gap), supervisor none, attempt invoices-01/03-implement-2',
    )
  })

  it('joins the failures that sent a step back', () => {
    expect(
      progressLine(
        started({
          request: {
            ...request,
            failures: [
              { step: { id: StepId.parse('lint'), attempt: 1 }, class: 'checks-red' },
              { step: { id: id.defaultStep('validate'), attempt: 2 }, class: 'acceptance-gap' },
            ],
          },
        }),
        false,
      ),
    ).toContain(', sent by lint (checks-red), validate (acceptance-gap), supervisor none')
  })

  it('calls a failure with no class failed', () => {
    expect(
      progressLine(
        started({ request: { ...request, failures: [{ step: { id: id.defaultStep('validate'), attempt: 2 } }] } }),
        false,
      ),
    ).toContain(', sent by validate (failed), supervisor none')
  })

  it('marks an attempt a resumed run rejoined, with its supervisor', () => {
    expect(
      progressLine(
        started({ attemptId: AttemptId.parse('invoices-01/01-validate-2'), supervisor: 'tmux', rejoined: true }),
        false,
      ),
    ).toBe('ticket 01: validate rejoined #2 in invoices-01, supervisor tmux, attempt invoices-01/01-validate-2')
  })

  it('prints no model for a step on the session’s default', () => {
    expect(progressLine({ ...end, error: 'no outcome' }, false)).toBe(
      'ticket 01: validate #2 crashed, $0.50: no outcome',
    )
  })

  it('keeps to the result line otherwise', () => {
    expect(progressLine(end, false)).toBe('ticket 01: validate #2 passed, $0.50')
  })

  it.for(HOSTILE)("keeps the agent's failure class and error on the end line, %s spelled out", ([, char, shown]) => {
    const failed: RunnerEvent = {
      ...end,
      outcome: { result: 'failed', failureClass: `checks${char}red`, error: `lint${char}fails`, decisions: [] },
    }

    expect(progressLine(failed, false)).toBe(
      `ticket 01: validate #2 failed (checks${shown}red: lint${shown}fails), $0.50`,
    )
    expect(progressLine({ ...end, error: `no${char}outcome` }, false)).toBe(
      `ticket 01: validate #2 crashed, $0.50: no${shown}outcome`,
    )
  })

  it.for(HOSTILE)(
    'keeps the failure class that sent a step back on the start line, %s spelled out',
    ([, char, shown]) => {
      expect(
        progressLine(
          started({
            request: {
              ...request,
              step: id.defaultStep('implement'),
              failures: [{ step: { id: id.defaultStep('validate'), attempt: 1 }, class: `acceptance${char}gap` }],
            },
            attemptId: AttemptId.parse('invoices-01/03-implement-2'),
          }),
          false,
        ),
      ).toBe(
        `ticket 01: implement #2 started in invoices-01, sent by validate (acceptance${shown}gap), supervisor none, attempt invoices-01/03-implement-2`,
      )
    },
  )

  it('keeps a warning and the error of an environment action on their line', () => {
    expect(progressLine({ type: 'warning', message: 'slow\n\u001b[2Kdisk' }, false)).toBe(
      'warning: slow \\u001b[2Kdisk',
    )
    expect(
      progressLine({ type: 'environment', where: 'invoices-01', action: 'start', error: 'no\n\u009bdocker' }, false),
    ).toBe('invoices-01: start failed, no \\u009bdocker')
  })

  it("spells out the control and format characters of a printed handoff and keeps the JSON's own line breaks", () => {
    expect(progressLine({ ...end, handoff: { summary: 'a\u009bb\u202ec\nd' } }, true)).toBe(
      ['ticket 01: validate #2 passed, $0.50', '    {', '      "summary": "a\\u009bb\\u202ec\\nd"', '    }'].join('\n'),
    )
  })

  it('leaves the outcome it prints as written', () => {
    const outcome = { result: 'failed' as const, failureClass: 'red', error: 'a\nb', decisions: [] }

    progressLine({ ...end, outcome }, false)

    expect(outcome.error).toBe('a\nb')
  })
})

describe('the progress line of an environment queued for a workspace slot', () => {
  it('prints its place in the queue', () => {
    expect(
      progressLine(
        { type: 'environment', where: 'invoices-02', action: 'queue', ticket: id.SECOND_TICKET, place: 2, of: 3 },
        false,
      ),
    ).toBe('invoices-02 is queued for a workspace slot: place 2 of 3')
  })

  it('prints the slot it takes after its wait', () => {
    expect(
      progressLine({ type: 'environment', where: 'invoices-02', action: 'unqueue', ticket: id.SECOND_TICKET }, false),
    ).toBe('invoices-02 took a workspace slot')
  })

  it('prints why it left the queue without a slot', () => {
    expect(
      progressLine(
        {
          type: 'environment',
          where: 'invoices-02',
          action: 'unqueue',
          ticket: id.SECOND_TICKET,
          error: 'coder list failed',
        },
        false,
      ),
    ).toBe('invoices-02 left the queue for a workspace slot: coder list failed')
  })
})
