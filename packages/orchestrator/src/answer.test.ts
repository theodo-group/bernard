import { describe, expect, it } from 'vitest'
import { answersCheck } from './answer.ts'

describe('checking answers against the open questions', () => {
  it('names the ids no open question bears and the open questions left without an answer', () => {
    expect(answersCheck(['a', 'b'], ['b', 'c'])).toEqual({ unknown: ['c'], unanswered: ['a'] })
  })

  it('finds nothing wrong with an answer to each open question and no other', () => {
    expect(answersCheck(['a', 'b'], new Set(['b', 'a']))).toEqual({ unknown: [], unanswered: [] })
  })
})
