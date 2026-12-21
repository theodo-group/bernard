import { describe, expect, it } from 'vitest'
import { guideUrl } from './guide.ts'

describe('the link to a guide', () => {
  it.each([
    ['docs/overlay/tracker.md', '/docs/docs/overlay/tracker.html'],
    ['docs/overlay/tracker.md#when-an-issue-moves', '/docs/docs/overlay/tracker.html#when-an-issue-moves'],
  ])('opens %s on the documentation site', (page, url) => {
    expect(guideUrl(page)).toBe(url)
  })
})
