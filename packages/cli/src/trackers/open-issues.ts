import { OPEN_ISSUES_CAP, type OpenIssue, type OpenIssues } from '@bernard/contracts/tracker'

const PAGE_SIZE = 100

export interface OpenIssuesPage {
  issues: OpenIssue[]
  cursor: string | undefined
}

export async function openIssuesOf(
  readPage: (page: { size: number; cursor: string | undefined }) => Promise<OpenIssuesPage>,
): Promise<OpenIssues> {
  const issues: OpenIssue[] = []
  let cursor: string | undefined
  for (;;) {
    const room = OPEN_ISSUES_CAP - issues.length
    const page = await readPage({ size: Math.min(PAGE_SIZE, room), cursor })
    issues.push(...page.issues.slice(0, room))
    const more = page.cursor !== undefined
    if (page.issues.length === 0 || page.issues.length >= room || !more) {
      return { issues, partial: page.issues.length > room || (more && issues.length >= OPEN_ISSUES_CAP) }
    }
    cursor = page.cursor
  }
}
