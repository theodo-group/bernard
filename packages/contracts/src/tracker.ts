export const TRACKER_EVENTS = ['started', 'inReview', 'blocked', 'done'] as const
export type TrackerEvent = (typeof TRACKER_EVENTS)[number]

export interface TrackerIssue {
  key: string
  title: string
  markdown: string
}

export const OPEN_ISSUES_CAP = 500

export interface OpenIssue {
  key: string
  title: string
  status?: string
}

export interface OpenIssues {
  issues: OpenIssue[]
  partial: boolean
}

export interface NewIssue {
  title: string
  markdown: string
  parent?: string
}

export interface Tracker {
  /** The canonical key a value names, or none. Pure, no I/O. */
  keyOf: (value: string) => string | undefined
  featureOf: (key: string) => string
  read: (key: string) => Promise<TrackerIssue>
  exists: (key: string) => Promise<boolean>
  checkStatuses: () => Promise<void>
  /** The open issues of the project, at most `OPEN_ISSUES_CAP`, in the tool's order (the last updated first where it has none), no pull requests. Each `status` is a description ready to display; `partial` is true when more open issues exist. */
  open: () => Promise<OpenIssues>
  move: (key: string, event: TrackerEvent) => Promise<string | undefined>
  create: (issue: NewIssue) => Promise<string>
  /** `from` blocks `to`. */
  link: (link: { from: string; to: string }) => Promise<void>
}
