import { ActorId } from '@bernard/contracts/actor-id'
import { AttemptRef } from '@bernard/contracts/attempt-ref'
import { AttemptId, BranchName, HandoffName, StepId } from '@bernard/contracts/ids'
import type { StepRequest } from '@bernard/orchestrator/step/step'
import { id } from '@bernard/testing/ids'
import { anAttemptRef } from '@bernard/testing/step'
import { describe, expect, it } from 'vitest'
import type { RunnerEvent } from '#cli/runners/runner.ts'
import { progressLine } from './progress.ts'

const request: StepRequest = {
  ref: new AttemptRef(ActorId.forTicket(id.FEATURE, id.FIRST_TICKET), { step: id.defaultStep('validate'), attempt: 2 }),
  prompt: { params: {} },
  subagents: [],
  handoff: HandoffName.parse('validate'),
  maxSilence: 60_000,
  branch: BranchName.parse('ticket/invoices-01'),
  baseBranch: BranchName.parse('feat/invoices'),
}
const end: RunnerEvent = {
  type: 'step.end',
  where: 'invoices-01',
  request,
  outcome: { result: 'passed', decisions: [] },
  handoff: { summary: 'All criteria met.', bundleSize: 42 },
  usage: { durationMs: 1000, costUsd: 0.5 },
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
    expect(
      progressLine(
        {
          type: 'step.start',
          where: 'invoices-01',
          request,
          attemptId: AttemptId.parse('invoices-01/03-validate-2'),
          model: 'opus',
          supervisor: 'none',
        },
        false,
      ),
    ).toBe(
      'ticket 01: validate #2 started in invoices-01, supervisor none, model opus, attempt invoices-01/03-validate-2',
    )
  })

  it('names the one failure that sent a step back, with its class', () => {
    expect(
      progressLine(
        {
          type: 'step.start',
          where: 'invoices-01',
          request: {
            ...request,
            ref: anAttemptRef({ step: id.defaultStep('implement'), attempt: 2 }),
            failures: [{ step: { id: id.defaultStep('validate'), attempt: 1 }, class: 'acceptance-gap' }],
          },
          attemptId: AttemptId.parse('invoices-01/03-implement-2'),
          supervisor: 'none',
        },
        false,
      ),
    ).toBe(
      'ticket 01: implement #2 started in invoices-01, sent by validate (acceptance-gap), supervisor none, attempt invoices-01/03-implement-2',
    )
  })

  it('joins the failures that sent a step back', () => {
    expect(
      progressLine(
        {
          type: 'step.start',
          where: 'invoices-01',
          request: {
            ...request,
            failures: [
              { step: { id: StepId.parse('lint'), attempt: 1 }, class: 'checks-red' },
              { step: { id: id.defaultStep('validate'), attempt: 2 }, class: 'acceptance-gap' },
            ],
          },
          attemptId: AttemptId.parse('invoices-01/03-validate-2'),
          supervisor: 'none',
        },
        false,
      ),
    ).toContain(', sent by lint (checks-red), validate (acceptance-gap), supervisor none')
  })

  it('calls a failure with no class failed', () => {
    expect(
      progressLine(
        {
          type: 'step.start',
          where: 'invoices-01',
          request: { ...request, failures: [{ step: { id: id.defaultStep('validate'), attempt: 2 } }] },
          attemptId: AttemptId.parse('invoices-01/03-validate-2'),
          supervisor: 'none',
        },
        false,
      ),
    ).toContain(', sent by validate (failed), supervisor none')
  })

  it('marks an attempt a resumed run rejoined, with its supervisor', () => {
    expect(
      progressLine(
        {
          type: 'step.start',
          where: 'invoices-01',
          request,
          attemptId: AttemptId.parse('invoices-01/01-validate-2'),
          supervisor: 'tmux',
          rejoined: true,
        },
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
})
