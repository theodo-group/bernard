import { expect, it } from 'vitest'
import { applyReview } from '#contracts/core/prompts/apply-review.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { resolveSlots } from '#contracts/prompt/slots.ts'

const ctx = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}

it("tells apply-review to answer another lane's findings in the fields its handoff adds beside findingsFrom", () => {
  const text = applyReview().text({ ...ctx, slots: resolveSlots(coreSlots, { values: {}, ctx }) })

  expect(text).toContain(
    'No review handoff: `blocked`, saying which is missing. When the failures also hold the handoff of another lane of the review, answer its findings in the fields your handoff adds beside `findingsFrom`, if it has any.',
  )
})
