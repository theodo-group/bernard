import { ActorId } from '@bernard/contracts/actor-id'
import { FeatureName, StepId, TicketId } from '@bernard/contracts/ids'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import { describe, expect, it } from 'vitest'
import { causeKey, causesOf, type Occurrence, reviewOccurrences } from './causes.ts'
import type { KeptFinding } from './review-handoff.ts'

const feature = FeatureName.parse('alpha')

const finding = (overrides: Partial<KeptFinding> = {}): KeptFinding => ({
  reviewer: 'review-tests',
  category: 'tests',
  file: 'src/cart.ts',
  line: 3,
  rule: null,
  severity: 'major',
  finding: 'The empty cart is never reached by a scenario.',
  fix: 'Add a scenario with an empty cart.',
  ...overrides,
})

const comments = finding({ reviewer: 'review-quality', category: 'standards', rule: 'CLAUDE.md § Comments' })

const attempt = (number: number, at = '2026-11-01T10:00:00.000Z') => ({
  ref: new AttemptRef(ActorId.forTicket(feature, TicketId.parse('01')), {
    step: StepId.parse('code-review'),
    attempt: number,
  }),
  at,
  record: `docs/features/alpha/.pipeline/01/code-review-${number}/handoff.json`,
})

describe('cause keys', () => {
  it.each([
    [{ kind: 'failure', step: 'validate', failureClass: 'acceptance-gap' }, 'failure:validate:acceptance-gap'],
    [{ kind: 'crash', step: 'implement' }, 'crash:implement'],
    [{ kind: 'exhausted', step: 'implement' }, 'exhausted:implement'],
    [{ kind: 'changes-requested', step: 'review' }, 'changes-requested:review'],
    [
      {
        kind: 'review',
        step: 'code-review',
        reviewer: 'review-quality',
        category: 'standards',
        rule: 'CLAUDE.md § Comments',
      },
      'review:code-review:review-quality:standards:CLAUDE.md § Comments',
    ],
    [
      { kind: 'review', step: 'code-review', reviewer: 'review-tests', category: 'tests' },
      'review:code-review:review-tests:tests',
    ],
  ] as const)('keys the cause %o as %s', (cause, key) => {
    expect(causeKey(cause)).toBe(key)
  })

  it('gives every cause of the digest its key', () => {
    const causes = causesOf([
      { kind: 'crash', step: 'implement', feature },
      ...reviewOccurrences(attempt(1), [comments]),
    ])
    expect(causes.map(({ key }) => key)).toEqual([
      'crash:implement',
      'review:code-review:review-quality:standards:CLAUDE.md § Comments',
    ])
  })
})

describe('review causes', () => {
  it('shares an attempt among its review causes in proportion to their failing findings', () => {
    const causes = causesOf(reviewOccurrences(attempt(1), [finding(), finding(), comments, finding()]))
    expect(causes.map(({ key, count, attempts, findings }) => ({ key, count, attempts, findings }))).toEqual([
      { key: 'review:code-review:review-tests:tests', count: 0.75, attempts: 1, findings: 3 },
      {
        key: 'review:code-review:review-quality:standards:CLAUDE.md § Comments',
        count: 0.25,
        attempts: 1,
        findings: 1,
      },
    ])
  })

  it('makes the costs of the review causes add up to the failed attempts', () => {
    const causes = causesOf([
      ...reviewOccurrences(attempt(1), [finding(), finding(), finding(), comments]),
      ...reviewOccurrences(attempt(2), [comments]),
      ...reviewOccurrences(attempt(3), [finding(), comments]),
    ])
    expect(causes.map(({ count, attempts, findings }) => ({ count, attempts, findings }))).toEqual([
      { count: 1.75, attempts: 3, findings: 3 },
      { count: 1.25, attempts: 2, findings: 4 },
    ])
  })

  it('rounds the shared cost of a review cause to 2 decimals', () => {
    const security = finding({ reviewer: 'review-security-bugs', category: 'bug' })
    const causes = causesOf(reviewOccurrences(attempt(1), [finding(), comments, security]))
    expect(causes.map(({ count }) => count)).toEqual([0.33, 0.33, 0.33])
  })

  it('ignores the minor findings and the nits, in the groups and in the shares', () => {
    const causes = causesOf(
      reviewOccurrences(attempt(1), [
        finding({ severity: 'minor' }),
        comments,
        finding({ severity: 'nit' }),
        finding({ severity: 'blocking' }),
      ]),
    )
    expect(causes.map(({ key, count, findings }) => ({ key, count, findings }))).toEqual([
      { key: 'review:code-review:review-quality:standards:CLAUDE.md § Comments', count: 0.5, findings: 1 },
      { key: 'review:code-review:review-tests:tests', count: 0.5, findings: 1 },
    ])
  })

  it('makes no review cause of an attempt whose findings are all minor', () => {
    expect(reviewOccurrences(attempt(1), [finding({ severity: 'minor' }), finding({ severity: 'nit' })])).toEqual([])
  })

  it('groups a finding without a rule by reviewer and category, and gives the cause no rule', () => {
    const [cause] = causesOf(reviewOccurrences(attempt(1), [finding()]))
    expect(cause).toMatchObject({ kind: 'review', step: 'code-review', reviewer: 'review-tests', category: 'tests' })
    expect(cause).not.toHaveProperty('rule')
  })

  it('keeps the rule of a finding apart from the same reviewer and category without one', () => {
    const ruled = finding({ rule: 'CONTRIBUTING.md § Tests' })
    const causes = causesOf(reviewOccurrences(attempt(1), [finding(), ruled]))
    expect(causes.map((cause) => (cause.kind === 'review' ? cause.rule : undefined))).toEqual([
      undefined,
      'CONTRIBUTING.md § Tests',
    ])
  })

  it('samples one finding of the latest attempt, by its index in the handoff, cut to 160 and its fix to 80', () => {
    const long = finding({ finding: 'f'.repeat(300), fix: 'x'.repeat(300) })
    const [cause] = causesOf([
      ...reviewOccurrences(attempt(1, '2026-11-01T10:00:00.000Z'), [finding()]),
      ...reviewOccurrences(attempt(2, '2026-11-03T10:00:00.000Z'), [finding({ severity: 'minor' }), comments, long]),
      ...reviewOccurrences(attempt(3, '2026-11-02T10:00:00.000Z'), [finding()]),
    ]).filter((cause) => cause.kind === 'review' && cause.reviewer === 'review-tests')
    expect(cause?.samples).toEqual([
      {
        feature,
        ticket: TicketId.parse('01'),
        attempt: 2,
        record: 'docs/features/alpha/.pipeline/01/code-review-2/handoff.json',
        finding: 2,
        excerpt: 'f'.repeat(160),
        fix: 'x'.repeat(80),
      },
    ])
  })

  it('keeps 3 samples of a cause of another kind', () => {
    const crash = (at: string): Occurrence => ({
      kind: 'crash',
      step: 'implement',
      feature,
      at,
      sample: { feature, record: `log.jsonl:${at}`, excerpt: 'died' },
    })
    const [cause] = causesOf(['01', '02', '03', '04'].map((day) => crash(`2026-11-${day}T10:00:00.000Z`)))
    expect(cause?.samples?.map(({ record }) => record)).toEqual([
      'log.jsonl:2026-11-04T10:00:00.000Z',
      'log.jsonl:2026-11-03T10:00:00.000Z',
      'log.jsonl:2026-11-02T10:00:00.000Z',
    ])
  })

  it('ranks a review cause by its shared cost among the causes of other kinds', () => {
    const causes = causesOf([
      { kind: 'crash', step: 'implement', feature },
      ...reviewOccurrences(attempt(1), [finding(), finding(), comments, finding()]),
      ...reviewOccurrences(attempt(2), [finding()]),
    ])
    expect(causes.map(({ kind, count }) => [kind, count])).toEqual([
      ['review', 1.75],
      ['crash', 1],
      ['review', 0.25],
    ])
  })
})
