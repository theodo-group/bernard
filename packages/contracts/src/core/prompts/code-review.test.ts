import { describe, expect, it } from 'vitest'
import { coreSlots } from '#contracts/core/slots.ts'
import { resolveSlots } from '#contracts/prompt/slots.ts'
import { codeReview } from './code-review.ts'
import { implement } from './implement.ts'

const context = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}

const contextWith = (values: unknown) => ({ ...context, slots: resolveSlots(coreSlots, { values, ctx: context }) })

const NO_CHECKS = 'When it documents none, say so in the recap and go on.'

describe('the checks of the code review', () => {
  it('goes on without checks when the project leaves the check command to its default', () => {
    expect(codeReview().text(contextWith({}))).toContain(
      `The check command documented in \`CLAUDE.md\`: format, lint, type-check, tests. ${NO_CHECKS}`,
    )
  })

  it('runs the check command the project fills, with no word about a missing one', () => {
    const text = codeReview().text(contextWith({ checks: { command: '`pnpm check`' } }))
    expect(text).toContain('Run:\n\n`pnpm check`\n\nRed stops the review')
    expect(text).not.toContain(NO_CHECKS)
  })

  it('says what a review that stops before its reviewers hands off', () => {
    expect(codeReview().text(contextWith({}))).toContain(
      'A review that stops before its reviewers, on a scope, checks or files it cannot review, still hands off',
    )
  })

  it('leaves the other prompts that read the check command without it', () => {
    expect(implement().text(contextWith({}))).not.toContain(NO_CHECKS)
  })
})
