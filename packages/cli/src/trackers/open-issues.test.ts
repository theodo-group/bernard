import { describe, expect, it } from 'vitest'
import { openIssuesOf } from './open-issues.ts'

describe('the open issues of a tracker', () => {
  it('stops at an empty page that claims another, as a whole list', async () => {
    const sizes: number[] = []
    const listed = await openIssuesOf(async ({ size }) => {
      sizes.push(size)
      return { issues: [], cursor: 'next' }
    })
    expect(listed).toEqual({ issues: [], partial: false })
    expect(sizes).toEqual([100])
  })

  it('keeps 500 issues of a page longer than asked, and marks the list partial', async () => {
    const issues = Array.from({ length: 250 }, (_, index) => ({ key: `#${index}`, title: 'Issue' }))
    let pages = 0
    const listed = await openIssuesOf(async () => {
      pages += 1
      return { issues: pages < 4 ? issues.slice(0, 100) : issues, cursor: pages < 4 ? String(pages) : undefined }
    })
    expect(listed.issues).toHaveLength(500)
    expect(listed.partial).toBe(true)
  })
})
