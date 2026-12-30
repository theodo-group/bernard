import { describe, expect, it } from 'vitest'
import { applyReview } from '#contracts/core/prompts/apply-review.ts'
import { implement } from '#contracts/core/prompts/implement.ts'
import { coreSlots } from '#contracts/core/slots.ts'
import { resolveSlots } from '#contracts/prompt/slots.ts'

const context = {
  harness: { name: 'claude-code', skillsDir: '.claude/skills', subagentTool: 'Agent', contextFile: 'CLAUDE.md' },
  forge: {},
  project: { name: 'Acme', language: 'English' },
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
}

const slots = resolveSlots(coreSlots, { values: {}, ctx: context })

describe('the previous handoff a retried step reads', () => {
  it.each([
    ['implement', implement],
    ['apply-review', applyReview],
  ])('is the latest one %s finds, past the attempts that crashed without one', (_step, prompt) => {
    const text = prompt().text({ ...context, slots })
    expect(text).toContain(
      'the `handoff.json` of the latest earlier attempt that holds one, in the directories next to your `handoffDir` numbered below `attempt`: a crashed attempt leaves none',
    )
    expect(text).not.toContain('attempt − 1')
  })
})
