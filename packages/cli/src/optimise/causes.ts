import type { Severity } from '@bernard/contracts/handoffs/review'
import type { FeatureName, TicketId } from '@bernard/contracts/ids'
import type { KeptFinding } from './review-handoff.ts'

const MAX_CAUSES = 20
const MAX_SAMPLES_PER_CAUSE = 3
const MAX_SAMPLES_PER_REVIEW_CAUSE = 1

export const MAX_EXCERPT = 160
const MAX_FIX = 80

const FAILING_SEVERITIES: Severity[] = ['blocking', 'major']

export type CauseIdentity =
  | { kind: 'failure'; step: string; failureClass: string }
  | { kind: 'review'; step: string; reviewer: string; category: string; rule?: string }
  | { kind: 'crash' | 'exhausted' | 'changes-requested'; step: string }

export type Cause = CauseIdentity & {
  key: string
  count: number
  attempts?: number
  findings?: number
  features: FeatureName[]
  lastAt?: string
  samples?: Sample[]
}

export interface RecordSample {
  feature: FeatureName
  ticket?: TicketId
  attempt?: number
  record: string
  excerpt: string
}

interface FindingSample {
  feature: FeatureName
  ticket?: TicketId
  attempt: number
  record: string
  finding: number
  excerpt: string
  fix: string
}

type Sample = RecordSample | FindingSample

export type Occurrence = CauseIdentity & {
  feature: FeatureName
  at?: string
  sample?: Sample
  share?: number
  findings?: number
}

interface DatedSample {
  at?: string
  sample: Sample
}

export function causeKey(cause: CauseIdentity): string {
  switch (cause.kind) {
    case 'failure':
      return `failure:${cause.step}:${cause.failureClass}`
    case 'review':
      return [
        'review',
        cause.step,
        cause.reviewer,
        cause.category,
        ...(cause.rule === undefined ? [] : [cause.rule]),
      ].join(':')
    default:
      return `${cause.kind}:${cause.step}`
  }
}

export const USAGE_KEY_PREFIX = 'usage:'

export const stepOfKey = (key: string): string => key.split(':')[1] ?? ''

export function latest(last: string | undefined, at: string | undefined): string | undefined {
  return at === undefined || (last !== undefined && last >= at) ? last : at
}

export function reviewOccurrences(
  attempt: { step: string; feature: FeatureName; ticket?: TicketId; attempt: number; at?: string; record: string },
  findings: KeptFinding[],
): Occurrence[] {
  const failing = findings.flatMap((finding, index) =>
    FAILING_SEVERITIES.includes(finding.severity) ? [{ ...finding, index }] : [],
  )
  const groups = new Map<string, { identity: CauseIdentity; first: (typeof failing)[number]; findings: number }>()
  for (const finding of failing) {
    const identity: CauseIdentity = {
      kind: 'review',
      step: attempt.step,
      reviewer: finding.reviewer,
      category: finding.category,
      ...(finding.rule !== null && { rule: finding.rule }),
    }
    const key = causeKey(identity)
    const group = groups.get(key) ?? { identity, first: finding, findings: 0 }
    group.findings += 1
    groups.set(key, group)
  }
  return [...groups.values()].map(({ identity, first, findings }) => ({
    ...identity,
    feature: attempt.feature,
    ...(attempt.at !== undefined && { at: attempt.at }),
    share: findings / failing.length,
    findings,
    sample: {
      feature: attempt.feature,
      ...(attempt.ticket !== undefined && { ticket: attempt.ticket }),
      attempt: attempt.attempt,
      record: attempt.record,
      finding: first.index,
      excerpt: first.finding.slice(0, MAX_EXCERPT),
      fix: first.fix.slice(0, MAX_FIX),
    },
  }))
}

export function causesOf(occurrences: Occurrence[]): Cause[] {
  const causes = new Map<string, Cause & { dated?: DatedSample[] }>()
  for (const { feature, at, sample, share = 1, findings, ...identity } of occurrences) {
    const key = causeKey(identity)
    const known = causes.get(key) ?? {
      key,
      ...identity,
      count: 0,
      ...(identity.kind === 'review' && { attempts: 0, findings: 0 }),
      features: [],
    }
    known.count += share
    countReview(known, findings)
    if (!known.features.includes(feature)) {
      known.features.push(feature)
    }
    const lastAt = latest(known.lastAt, at)
    if (lastAt !== undefined) {
      known.lastAt = lastAt
    }
    if (sample !== undefined) {
      known.dated = [...(known.dated ?? []), { ...(at !== undefined && { at }), sample }]
    }
    causes.set(key, known)
  }
  return [...causes.values()]
    .map((cause) => ({ ...cause, count: Math.round(cause.count * 100) / 100 }))
    .toSorted((a, b) => b.count - a.count || b.features.length - a.features.length)
    .slice(0, MAX_CAUSES)
    .map(({ dated, ...cause }) => ({
      ...cause,
      ...(dated !== undefined && {
        samples: dated
          .toSorted((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
          .slice(0, cause.kind === 'review' ? MAX_SAMPLES_PER_REVIEW_CAUSE : MAX_SAMPLES_PER_CAUSE)
          .map(({ sample }) => sample),
      }),
    }))
}

function countReview(cause: Cause, findings = 0): void {
  if (cause.attempts !== undefined && cause.findings !== undefined) {
    cause.attempts += 1
    cause.findings += findings
  }
}
