import { describe, expect, it } from 'vitest'
import { CiRedHandoffSchema } from '#contracts/handoffs/ci-red.ts'
import { HandoffName } from '#contracts/ids.ts'
import { answerSchema } from '#contracts/step/answer.ts'

describe('the handoff of describe', () => {
  const answer = (handoff: Record<string, unknown>) =>
    answerSchema(HandoffName.parse('describe'), {}).safeParse({
      outcome: { result: 'passed', decisions: [] },
      handoff,
    })
  const described = (description: Record<string, unknown>) => answer({ summary: 'Described.', description })
  const feature = { kind: 'feature', featureTitle: 'feat(DATA-12): export invoices', featureSection: 'Exports.' }
  const ticket = { kind: 'ticket', title: 'feat(DATA-13): csv', body: 'What it does.' }

  it.each([
    { title: 'the title and section of the feature pull request', description: feature },
    { title: 'the line that closes its issue', description: { ...feature, featureCloses: 'Closes #12' } },
    { title: 'the title and body of the ticket’s own pull request', description: ticket },
  ])('carries $title', ({ description }) => {
    expect(described(description).success).toBe(true)
  })

  it.each([
    { title: 'a feature’s without its title', description: { kind: 'feature', featureSection: 'Exports.' } },
    { title: 'a feature’s without its section', description: { kind: 'feature', featureTitle: 'feat: x' } },
    { title: 'a ticket’s without its title', description: { kind: 'ticket', body: 'What it does.' } },
    { title: 'a ticket’s without its body', description: { kind: 'ticket', title: 'feat: x' } },
    { title: 'one of no kind', description: { title: 'feat: x', body: 'What it does.' } },
    { title: 'a ticket’s with a field of the feature’s', description: { ...ticket, featureCloses: 'Closes #12' } },
    { title: 'a feature’s with a field of the ticket’s', description: { ...feature, title: 'feat: x' } },
  ])('refuses the description of $title', ({ description }) => {
    expect(described(description).success).toBe(false)
  })

  it('refuses an answer with no description, or with a field of its own', () => {
    expect(answer({ summary: 'Described.' }).success).toBe(false)
    expect(answer({ summary: 'Described.', description: feature, notes: 'x' }).success).toBe(false)
  })
})

describe('the handoff of a red CI', () => {
  it('lists the failed checks with their name, state and link', () => {
    const failedChecks = [{ name: 'unit', state: 'FAILURE', link: 'https://ci.example/1' }]
    expect(CiRedHandoffSchema.parse({ failedChecks })).toEqual({ failedChecks })
    expect(CiRedHandoffSchema.safeParse({ failedChecks: [{ name: 'unit' }] }).success).toBe(false)
  })
})

describe('a finding the agent will not fix', () => {
  const keep = {
    id: 'keep-the-rounding',
    question: 'Fix the rounding the validator found again?',
    choice: 'Keep the code.',
    why: 'The plan rounds each line, not the total.',
    options: ['Fix it.'],
  }
  const checks = { command: 'pnpm check', green: true }
  const implemented = (decisions: unknown[]) =>
    answerSchema(HandoffName.parse('implement'), {}).safeParse({
      outcome: { result: 'passed', decisions },
      handoff: {
        criteria: [{ criterion: '1. The total applies the discount', tests: ['test/orders.test.ts › discount'] }],
        findingsFrom: 'docs/features/invoices/.pipeline/01/validate-2/handoff.json',
        verdicts: [{ finding: 0, verdict: 'questioned', decision: 'keep-the-rounding' }],
        checks,
      },
    })
  const applied = (decisions: unknown[]) =>
    answerSchema(HandoffName.parse('apply-review'), {}).safeParse({
      outcome: { result: 'passed', decisions },
      handoff: {
        findingsFrom: 'docs/features/invoices/.pipeline/01/code-review-2/handoff.json',
        verdicts: [
          { finding: 0, severity: 'major', verdict: 'fixed' },
          { finding: 1, severity: 'major', verdict: 'questioned', decision: 'keep-the-rounding' },
        ],
        checks,
      },
    })

  it('is answered in implement by the decision the outcome logs', () => {
    expect(implemented([keep]).success).toBe(true)
  })

  it('is refused in implement when its decision is not logged, so no finding is dropped', () => {
    const answer = implemented([{ ...keep, id: 'keep-the-total' }])
    expect(answer.success).toBe(false)
    expect(answer.error?.issues).toEqual([
      expect.objectContaining({
        path: ['handoff', 'verdicts', 0, 'decision'],
        message: 'the verdict names the decision "keep-the-rounding", which the outcome does not log in `decisions`',
      }),
    ])
  })

  it('is answered in apply-review by the decision the outcome logs', () => {
    expect(applied([keep]).success).toBe(true)
  })

  it('is refused in apply-review when the outcome logs no decision', () => {
    const answer = applied([])
    expect(answer.success).toBe(false)
    expect(answer.error?.issues.map(({ path }) => path)).toEqual([['handoff', 'verdicts', 1, 'decision']])
  })
})
