import { describe, expect, it } from 'vitest'
import { answersCheck } from './answer.ts'

describe('checking answers against the decisions of a step', () => {
  it('names the ids no decision bears and the decisions left without an answer', () => {
    expect(answersCheck(['a', 'b'], ['b', 'c'])).toEqual({ unknown: ['c'], unanswered: ['a'] })
  })

  it('finds nothing wrong with an answer to each decision and no other', () => {
    expect(answersCheck(['a', 'b'], new Set(['b', 'a']))).toEqual({ unknown: [], unanswered: [] })
  })
})
