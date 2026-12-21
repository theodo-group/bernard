import { describe, expect, it } from 'vitest'
import { DRAWING } from './pipeline-page.ts'

describe('pipeline page drawing', () => {
  it('pairs the light and dark feature-run images with the same alt text', () => {
    const alt =
      "A feature's run, from its plan to its pull request: the upstream steps, the tickets, each ticket's graph, the gates and the record."
    expect(DRAWING).toBe(
      `![${alt}](assets/feature-run-light.svg#gh-light-mode-only)\n![${alt}](assets/feature-run-dark.svg#gh-dark-mode-only)`,
    )
  })
})
