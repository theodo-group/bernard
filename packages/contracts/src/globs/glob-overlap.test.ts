import { describe, expect, it } from 'vitest'
import { globsOverlap } from './glob-overlap.ts'

describe('two globs of write scopes', () => {
  it('overlap when one glob holds the other', () => {
    expect(globsOverlap('src/**', 'src/a/**')).toBe(true)
    expect(globsOverlap('src/a/*.ts', 'src/**')).toBe(true)
  })

  it('do not overlap when their literal prefixes diverge', () => {
    expect(globsOverlap('src/a/**', 'src/b/**')).toBe(false)
  })

  it('overlap whatever the other glob is when one is `**`', () => {
    expect(globsOverlap('**', 'docs/readme.md')).toBe(true)
  })

  it('overlap whatever the other glob is when the first segment is a wildcard', () => {
    expect(globsOverlap('*/src/**', 'docs/**')).toBe(true)
  })

  it('overlap when a glob is the folder the other one lies in', () => {
    expect(globsOverlap('src', 'src/a.ts')).toBe(true)
  })
})
