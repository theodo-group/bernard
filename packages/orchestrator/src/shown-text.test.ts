import { describe, expect, it } from 'vitest'
import { shownPath, shownProse } from './shown-text.ts'

describe('a path as a human reads it', () => {
  it('spells out the characters that would forge a line or move the cursor', () => {
    expect(shownPath('a\nb\u001b[2K\u202e.md')).toBe('a\\u000ab\\u001b[2K\\u202e.md')
  })

  it('leaves the others as they are', () => {
    expect(shownPath('docs/café "x".md')).toBe('docs/café "x".md')
  })
})

describe("an agent's prose as a human reads it", () => {
  it('folds each run of whitespace, line breaks included, into one space, and trims the ends', () => {
    expect(shownProse('a\n\n b')).toBe('a b')
    expect(shownProse(' \r\na\u2028b\u2029c\t \n')).toBe('a b c')
  })

  it.each([
    ['\u001b', '\\u001b'],
    ['\u009b', '\\u009b'],
    ['\u202e', '\\u202e'],
    ['\u0085', '\\u0085'],
  ])('spells out %j', (char, spelled) => {
    expect(shownProse(`a${char}[2Kb`)).toBe(`a${spelled}[2Kb`)
  })

  it('leaves the other characters as they are', () => {
    expect(shownProse('Which currency, € or "$"?')).toBe('Which currency, € or "$"?')
  })
})
