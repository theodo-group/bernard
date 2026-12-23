import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTraceLine } from '@bernard/contracts/record/trace'
import { describe, expect, it } from 'vitest'
import { decisionGroups } from './decisions.ts'
import { deriveRun } from './derive.ts'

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

const groupsOf = (lines: object[]) =>
  decisionGroups(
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

  it('groups every decision by ticket, step and attempt, in the order the run took them, with the gates’ auto-approvals', () => {
    expect(
      groupsOf(run).map(({ ticket, step, attempt, decisions }) => ({ ticket, step, attempt, count: decisions.length })),
    ).toEqual([
      { ticket: undefined, step: 'plan', attempt: 1, count: 1 },
      { ticket: undefined, step: 'plan-review', attempt: undefined, count: 1 },
      { ticket: '01', step: 'implement', attempt: 1, count: 2 },
    ])
  })

  it('takes the status a recorded decision carries over the attempt’s awaiting one, here taken alone', () => {
    expect(groupsOf(run)[0]?.decisions).toEqual([
      {
        kind: 'agent',
        id: 'pdf',
        question: 'Which PDF library?',
        choice: 'pdfkit',
        why: 'It is already a dependency.',
        status: 'taken-alone',
      },
    ])
  })

  it('lists a gate the orchestrator approved without a human with its detail', () => {
    expect(groupsOf(run)[1]?.decisions).toEqual([{ kind: 'auto-approval', detail: 'approved plan-review' }])
  })

  it('marks a decision a human kept as confirmed, and one they changed as changed with their answer beside the choice', () => {
    expect(groupsOf(run)[2]?.decisions).toEqual([
      {
        kind: 'agent',
        id: 'currency',
        question: 'Which currency?',
        choice: 'EUR',
        why: 'The client invoices in euros.',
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
    expect(groupsOf(waiting)).toEqual([
      {
        ticket: '02',
        step: 'implement',
        attempt: 1,
        decisions: [
          {
            kind: 'agent',
            id: 'currency',
            question: 'Which currency?',
            choice: 'EUR',
            why: 'The client invoices in euros.',
            status: 'awaiting',
          },
        ],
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
      groupsOf([early, ...attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [pdf] })])[0]
        ?.decisions,
    ).toEqual([{ kind: 'agent', ...pdf, status: 'taken-alone' }])
  })

  it('is empty for a run that took no decision', () => {
    expect(groupsOf(attempt({ step: 'plan', attempt: 1, at: 1 }, { result: 'passed', decisions: [] }))).toEqual([])
  })
})

describe('the decisions of a run recorded with open questions', () => {
  const question = { id: 'scope', question: 'Does the export include drafts?', context: 'The spec is silent.' }
  const run = [
    ...attempt({ step: 'spec', attempt: 1, at: 1 }, { result: 'passed', openQuestions: [question] }),
    decision(3, { kind: 'open-questions', step: 'spec', detail: 'Does the export include drafts?' }),
  ]

  it('lists each question as asked, with no choice, once', () => {
    expect(groupsOf(run)).toEqual([
      {
        ticket: undefined,
        step: 'spec',
        attempt: 1,
        decisions: [{ kind: 'open-question', id: 'scope', question: 'Does the export include drafts?' }],
      },
    ])
  })
})

describe('the decisions of the viewer fixture', () => {
  const fixture = join(import.meta.dirname, '..', '..', '..', '..', 'fixtures', 'viewer-run')
  const groupsOfRun = (run: string) =>
    decisionGroups(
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
      groupsOfRun('20261102-160000').map(({ step, attempt, decisions }) => ({
        place: `${step} ${attempt ?? '-'}`,
        badges: decisions.map((taken) => (taken.kind === 'agent' ? taken.status : taken.kind)),
      })),
    ).toEqual([
      { place: 'research 1', badges: ['taken-alone'] },
      { place: 'spec 1', badges: ['confirmed', 'changed'] },
      { place: 'spec-review -', badges: ['auto-approval'] },
    ])
  })

  it('shows the question of a run recorded with open questions as asked', () => {
    expect(groupsOfRun('20261103-141000')).toEqual([
      {
        ticket: undefined,
        step: 'research',
        attempt: 1,
        decisions: [{ kind: 'open-question', id: 'receipts', question: 'Must every expense carry a receipt?' }],
      },
    ])
  })
})
