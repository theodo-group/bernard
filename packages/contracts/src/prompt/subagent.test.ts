import { describe, expect, it } from 'vitest'
import { defineAgent } from './subagent.ts'

describe('defineAgent', () => {
  it('records a subagent by its name', () => {
    const reviewer = defineAgent({
      name: 'review-tests',
      description: 'Reviews the tests of a change.',
      tools: ['read', 'grep'],
      model: 'deep',
      prompt: 'Review the tests.',
    })
    expect(JSON.stringify({ subagents: [reviewer] })).toBe('{"subagents":["review-tests"]}')
    expect(reviewer.prompt.toJSON()).toEqual({ freeText: true })
  })

  it('refuses a name a harness cannot use', () => {
    expect(() => defineAgent({ name: 'Review Tests', description: 'Reviews.', prompt: 'Review.' })).toThrow(
      /lowercase letters/,
    )
  })
})
