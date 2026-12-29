import { describe, expect, it } from 'vitest'
import { detectLanguage } from './detect.ts'

describe('detecting the language of the viewer', () => {
  it('reads a regional variant of a supported language as that language', () => {
    expect(detectLanguage(['fr-CA'], null)).toBe('fr')
  })

  it('falls back to English for a browser language that is not supported', () => {
    expect(detectLanguage(['de-DE'], null)).toBe('en')
  })

  it('falls back to English when the browser names no language', () => {
    expect(detectLanguage([], null)).toBe('en')
  })

  it('takes the first supported language of the browser, in its order', () => {
    expect(detectLanguage(['de', 'fr'], null)).toBe('fr')
    expect(detectLanguage(['en-GB', 'fr-BE'], null)).toBe('en')
  })

  it('reads a language tag whatever its case', () => {
    expect(detectLanguage(['FR-be'], null)).toBe('fr')
  })

  it('keeps the language the reader picked over the browser’s', () => {
    expect(detectLanguage(['fr-CA'], 'en')).toBe('en')
    expect(detectLanguage(['de-DE'], 'fr')).toBe('fr')
  })

  it('ignores a remembered value that is not a supported language', () => {
    expect(detectLanguage(['fr-CA'], 'de')).toBe('fr')
    expect(detectLanguage([], 'fr-CA')).toBe('en')
  })
})
