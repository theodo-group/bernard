import { describe, expect, it } from 'vitest'
import { checkHomePage } from './check-site.ts'

const images = [
  '<img src="/docs/assets/x-light.Bc1d.svg#gh-light-mode-only" alt="a">',
  '<img src="/docs/assets/x-dark.Ef2a.svg#gh-dark-mode-only" alt="a">',
].join('')

describe('checkHomePage', () => {
  it('passes a home page whose diagrams keep their fragment', () => {
    expect(checkHomePage(images)).toEqual([])
  })

  it('fails a diagram that lost its fragment', () => {
    expect(checkHomePage(images.replace('#gh-dark-mode-only', ''))).toEqual([
      'index.html: the dark diagram /docs/assets/x-dark.Ef2a.svg lost its #gh-dark-mode-only fragment',
    ])
  })

  it('fails a home page whose diagrams were inlined, as no light nor dark file is left', () => {
    const html = '<img src="data:image/svg+xml,%3Csvg%2F%3E" alt="a">'.repeat(2)
    expect(checkHomePage(html)).toEqual(['index.html: no light diagram', 'index.html: no dark diagram'])
  })
})
