import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { deriveRun } from '#viewer/src/run/derive.ts'
import { answerOf, questionOf, runDecisions, whyOf } from './decisions.ts'

const en = i18n.getFixedT('en')
const fr = i18n.getFixedT('fr')

const minute = (n: number) => `2026-12-01T10:${String(n).padStart(2, '0')}:00.000Z`

const request = ({ step, ticket, attempt }: { step: string; ticket?: string | undefined; attempt: number }) => ({
  feature: 'invoices',
  branch: ticket === undefined ? 'feat/invoices' : `ticket/invoices-${ticket}`,
  baseBranch: 'main',
  ...(ticket !== undefined && { ticket }),
  step,
  attempt,
  prompt: { params: {} },
  subagents: [],
  handoff: step,
})

function attempt(
  { step, ticket, attempt, at }: { step: string; ticket?: string; attempt: number; at: number },
  outcome: object,
) {
  const where = ticket === undefined ? 'feature' : `ticket-${ticket}`
  const placed = { where, step, attempt, ...(ticket !== undefined && { ticket }) }
  return [
    {
      ...placed,
      at: minute(at),
      type: 'step.start',
      attemptId: `${where}/${step}-${attempt}`,
      supervisor: 'none',
      request: request({ step, ticket, attempt }),
    },
    { ...placed, at: minute(at + 1), type: 'step.end', request: request({ step, ticket, attempt }), outcome },
  ]
}

const decision = (at: number, recorded: Record<string, unknown> & { ticket?: string }) => ({
  at: minute(at),
  type: 'decision',
  actor: recorded.ticket === undefined ? 'feature' : `ticket-${recorded.ticket}`,
  decision: recorded,
})

const rounding = { id: 'rounding', question: 'Round the totals?', choice: 'Half up', why: 'The spec rounds half up.' }
const currency = {
  id: 'currency',
  question: 'Which currency?',
  choice: 'EUR',
  why: 'The client invoices in euros.',
  options: ['USD'],
}
const pdf = { id: 'pdf', question: 'Which PDF library?', choice: 'pdfkit', why: 'It is already a dependency.' }

const decisionsOf = (lines: object[]) =>
  runDecisions(
    deriveRun([{ run: 'run-1', events: lines.flatMap((line) => parseTraceLine(JSON.stringify(line)) ?? []) }]),
  )

describe('the decisions of a run', () => {
  const run = [
    ...attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [pdf] }),
    decision(2, { kind: 'agent', step: 'plan', attempt: 1, ...pdf, status: 'taken-alone', detail: 'x' }),
    decision(3, { kind: 'auto-approval', step: 'plan-review', detail: 'approved plan-review' }),
    ...attempt(
      { step: 'implement', ticket: '01', attempt: 1, at: 4 },
      { result: 'passed', decisions: [currency, rounding] },
    ),
    decision(6, {
      kind: 'agent',
      step: 'implement',
      ticket: '01',
      attempt: 1,
      ...currency,
      answer: 'USD',
      status: 'changed',
      detail: 'x',
    }),
    decision(6, {
      kind: 'agent',
      step: 'implement',
      ticket: '01',
      attempt: 1,
      ...rounding,
      status: 'confirmed',
      detail: 'x',
    }),
    ...attempt({ step: 'implement', ticket: '01', attempt: 2, at: 7 }, { result: 'passed', decisions: [] }),
  ]

  it('places every decision by ticket, step and attempt, in the order the run took them, with the gates’ auto-approvals', () => {
    expect(
      decisionsOf(run).map((placed) => ({
        ticket: placed.ticket,
        step: placed.step,
        attempt: placed.attempt,
        question: questionOf(placed, en),
      })),
    ).toEqual([
      { ticket: undefined, step: 'plan', attempt: 1, question: 'Which PDF library?' },
      { ticket: undefined, step: 'plan-review', attempt: undefined, question: 'Gate plan-review' },
      { ticket: '01', step: 'implement', attempt: 1, question: 'Which currency?' },
      { ticket: '01', step: 'implement', attempt: 1, question: 'Round the totals?' },
    ])
  })

  it('answers with the human’s answer when they changed the choice, else the choice, and a gate with its approval', () => {
    expect(decisionsOf(run).map((placed) => answerOf(placed, fr))).toEqual(['pdfkit', 'Approuvée', 'USD', 'Half up'])
    expect(decisionsOf(run).map((placed) => answerOf(placed, en))).toEqual(['pdfkit', 'Approved', 'USD', 'Half up'])
  })

  it('names a gate’s auto-approval after its step in either language, and leaves the question Bernard wrote as it is', () => {
    expect(decisionsOf(run).map((placed) => questionOf(placed, fr))).toEqual([
      'Which PDF library?',
      'Gate plan-review',
      'Which currency?',
      'Round the totals?',
    ])
  })

  it('takes the status a recorded decision carries over the attempt’s awaiting one, here taken alone', () => {
    expect(decisionsOf(run)[0]?.decision).toEqual({
      kind: 'agent',
      id: 'pdf',
      question: 'Which PDF library?',
      choice: 'pdfkit',
      why: 'It is already a dependency.',
      status: 'taken-alone',
    })
  })

  it('lists a gate the orchestrator approved without a human with its detail', () => {
    expect(decisionsOf(run)[1]?.decision).toEqual({ kind: 'auto-approval', detail: 'approved plan-review' })
    expect(decisionsOf(run).map(whyOf)[1]).toBe('approved plan-review')
  })

  it('marks a decision a human kept as confirmed, and one they changed as changed with their answer beside the choice', () => {
    expect(
      decisionsOf(run)
        .slice(2)
        .map(({ decision }) => decision),
    ).toEqual([
      {
        kind: 'agent',
        id: 'currency',
        question: 'Which currency?',
        choice: 'EUR',
        why: 'The client invoices in euros.',
        options: ['USD'],
        answer: 'USD',
        status: 'changed',
      },
      {
        kind: 'agent',
        id: 'rounding',
        question: 'Round the totals?',
        choice: 'Half up',
        why: 'The spec rounds half up.',
        status: 'confirmed',
      },
    ])
  })

  it('marks the decisions of a step waiting on a human as awaiting', () => {
    const waiting = attempt(
      { step: 'implement', ticket: '02', attempt: 1, at: 1 },
      { result: 'passed', decisions: [currency] },
    )
    expect(decisionsOf(waiting)).toEqual([
      {
        ticket: '02',
        step: 'implement',
        attempt: 1,
        from: 'run-1/ticket-02/implement-1',
        decision: {
          kind: 'agent',
          id: 'currency',
          question: 'Which currency?',
          choice: 'EUR',
          why: 'The client invoices in euros.',
          options: ['USD'],
          status: 'awaiting',
        },
      },
    ])
  })

  it('lists a decision recorded before its attempt ended once', () => {
    const early = decision(1, {
      kind: 'agent',
      step: 'plan',
      attempt: 1,
      ...pdf,
      status: 'taken-alone',
      detail: 'x',
    })
    expect(
      decisionsOf([early, ...attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [pdf] })]),
    ).toEqual([
      {
        ticket: undefined,
        step: 'plan',
        attempt: 1,
        from: 'run-1/feature/plan-1',
        decision: { kind: 'agent', ...pdf, status: 'taken-alone' },
      },
    ])
  })

  it('gives each decision the attempt that took it, and a gate’s approval none', () => {
    expect(decisionsOf(run).map(({ from }) => from)).toEqual([
      'run-1/feature/plan-1',
      undefined,
      'run-1/ticket-01/implement-1',
      'run-1/ticket-01/implement-1',
    ])
  })

  it('gives a decision the attempt that ended, when a resumed run ran again the one an earlier run left', () => {
    const [start, end] = attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [pdf] })
    const events = (...lines: (object | undefined)[]) =>
      lines.flatMap((line) => parseTraceLine(JSON.stringify(line)) ?? [])
    const view = deriveRun([
      { run: 'run-1', events: events(start) },
      { run: 'run-2', events: events(start, end) },
      { run: 'run-3', events: events(start) },
    ])
    expect(runDecisions(view).map(({ from }) => from)).toEqual(['run-2/feature/plan-1'])
  })

  it('is empty for a run that took no decision', () => {
    expect(decisionsOf(attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [] }))).toEqual([])
  })
})

describe('the decisions of a run recorded with open questions', () => {
  const question = { id: 'scope', question: 'Does the export include drafts?', context: 'The spec is silent.' }
  const run = [
    ...attempt({ step: 'spec', attempt: 1, at: 1 }, { result: 'passed', openQuestions: [question] }),
    decision(3, { kind: 'open-questions', step: 'spec', detail: 'Does the export include drafts?' }),
  ]

  it('lists each question as asked, with no choice, once', () => {
    expect(decisionsOf(run)).toEqual([
      {
        ticket: undefined,
        step: 'spec',
        attempt: 1,
        from: 'run-1/feature/spec-1',
        decision: { kind: 'open-question', id: 'scope', question: 'Does the export include drafts?' },
      },
    ])
  })
})

describe('the decisions of the viewer fixture', () => {
  const fixture = join(import.meta.dirname, '..', '..', '..', '..', '..', 'fixtures', 'viewer-run')
  const decisionsOfRun = (run: string) =>
    runDecisions(
      deriveRun([
        {
          run,
          events: readFileSync(join(fixture, run, 'events.jsonl'), 'utf8')
            .split('\n')
            .flatMap((line) => parseTraceLine(line) ?? []),
        },
      ]),
    )

  it('shows each status of a run recording decisions, and the gate approved without a human', () => {
    expect(
      decisionsOfRun('20261102-160000').map(({ step, attempt, decision }) => ({
        place: `${step} ${attempt ?? '-'}`,
        badge: decision.kind === 'agent' ? decision.status : decision.kind,
      })),
    ).toEqual([
      { place: 'research 1', badge: 'taken-alone' },
      { place: 'spec 1', badge: 'confirmed' },
      { place: 'spec 1', badge: 'changed' },
      { place: 'spec-review -', badge: 'auto-approval' },
    ])
  })

  it('shows the question of a run recorded with open questions as asked', () => {
    expect(decisionsOfRun('20261103-141000')).toEqual([
      {
        ticket: undefined,
        step: 'research',
        attempt: 1,
        from: '20261103-141000/feature/research-1',
        decision: { kind: 'open-question', id: 'receipts', question: 'Must every expense carry a receipt?' },
      },
    ])
  })
})
