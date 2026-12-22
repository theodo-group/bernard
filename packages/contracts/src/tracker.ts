import { z } from 'zod'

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

export const TrackerSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('jira'),
    statuses: z.partialRecord(z.enum(TRACKER_EVENTS), z.string().min(1)),
    create: z.strictObject({ issueType: z.string().min(1), linkType: z.string().min(1).default('Blocks') }).optional(),
  }),
  z.strictObject({
    type: z.literal('github'),
    statuses: z.partialRecord(
      z.enum(TRACKER_EVENTS),
      z.record(z.string().min(1), z.string().min(1)).refine((fields) => Object.keys(fields).length > 0, {
        error: 'at least one field: leave the event out to move nothing',
      }),
    ),
    create: z.strictObject({ issueType: z.string().min(1) }).optional(),
  }),
  z.strictObject({
    type: z.literal('asana'),
    statuses: z.partialRecord(
      z.enum(TRACKER_EVENTS),
      z
        .strictObject({
          section: z.string().min(1).optional(),
          fields: z
            .record(z.string().min(1), z.string().min(1))
            .refine((fields) => Object.keys(fields).length > 0, {
              error: 'at least one field: leave `fields` out to set none',
            })
            .optional(),
          completed: z.boolean().optional(),
        })
        .refine(
          ({ section, fields, completed }) => section !== undefined || fields !== undefined || completed !== undefined,
          { error: 'a section, fields or completed: leave the event out to move nothing' },
        ),
    ),
    create: z
      .strictObject({
        tags: z.array(z.string().min(1)).min(1).optional(),
        assignee: z.string().min(1).optional(),
      })
      .optional(),
  }),
])
