export const TRACKER_EVENTS = ['started', 'inReview', 'blocked', 'done'] as const
export type TrackerEvent = (typeof TRACKER_EVENTS)[number]

export interface TrackerIssue {
  key: string
  title: string
  markdown: string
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
  move: (key: string, event: TrackerEvent) => Promise<string | undefined>
  create: (issue: NewIssue) => Promise<string>
  /** `from` blocks `to`. */
  link: (link: { from: string; to: string }) => Promise<void>
}
