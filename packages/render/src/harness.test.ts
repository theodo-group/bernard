import { describe, expect, it } from 'vitest'
import { GENERATED_NOTICE, markdownDocument } from './harness.ts'

describe('markdownDocument', () => {
  it('writes the frontmatter, the generated notice, then the body', () => {
    expect(markdownDocument({ name: 'review', description: 'Does review.' }, 'Body\n\n')).toBe(
      `---\nname: review\ndescription: Does review.\n---\n\n${GENERATED_NOTICE}\n\nBody\n`,
    )
  })

  it('leaves out a frontmatter field that is undefined', () => {
    expect(markdownDocument({ name: 'review', model: undefined }, 'Body')).not.toContain('model')
  })
})
