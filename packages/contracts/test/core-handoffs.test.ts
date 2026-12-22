import { describe, expect, it } from 'vitest'
import { answerSchema } from '#contracts/answer.ts'
import { CiRedHandoffSchema } from '#contracts/handoffs/ci-red.ts'
import { HandoffName } from '#contracts/ids.ts'

describe('the handoff of describe', () => {
  const answer = (handoff: Record<string, unknown>) =>
    answerSchema(HandoffName.parse('describe'), {}).safeParse({
      outcome: { result: 'passed', openQuestions: [] },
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
