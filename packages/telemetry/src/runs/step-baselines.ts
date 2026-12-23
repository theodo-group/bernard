import type { StepId } from '@bernard/contracts/ids'
import type { PastTraceEvent } from '#telemetry/trace.ts'
import type { StepBaseline } from './summary.ts'

/** A replayed attempt, taken from a record, lasts near zero: it says nothing of how long the step takes. */
const MIN_BASELINE_MS = 5_000

const MIN_BASELINE_SAMPLES = 5

const attemptKey = ({ ticket, step, attempt }: { ticket?: string | undefined; step: StepId; attempt: number }) =>
  `${ticket ?? ''}/${step}/${attempt}`

export type StepDuration = { step: StepId; ms: number }

export function durationsOf(events: PastTraceEvent[]): StepDuration[] {
  const rejoined = new Set(
    events.flatMap((event) => (event.type === 'step.start' && event.rejoined ? [attemptKey(event)] : [])),
  )
  return events.flatMap((event) =>
    event.type === 'step.end' &&
    !rejoined.has(attemptKey(event)) &&
    event.outcome?.result === 'passed' &&
    event.error === undefined &&
    event.usage !== undefined &&
    event.usage.durationMs >= MIN_BASELINE_MS
      ? [{ step: event.step, ms: event.usage.durationMs }]
      : [],
  )
}

const median = (sorted: number[]): number => {
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

const p90 = (sorted: number[]): number => sorted[Math.ceil(0.9 * sorted.length) - 1] ?? 0

export function baselinesOf(durations: StepDuration[]): Map<StepId, StepBaseline> {
  const byStep = new Map<StepId, number[]>()
  for (const { step, ms } of durations) {
    const all = byStep.get(step) ?? []
    all.push(ms)
    byStep.set(step, all)
  }
  const baselines = new Map<StepId, StepBaseline>()
  for (const [step, all] of byStep) {
    if (all.length >= MIN_BASELINE_SAMPLES) {
      const sorted = all.toSorted((a, b) => a - b)
      baselines.set(step, { medianMs: median(sorted), p90Ms: p90(sorted), samples: sorted.length })
    }
  }
  return baselines
}

type PastDecision = Extract<PastTraceEvent, { type: 'decision' }>['decision']

export type StepDecisions = { count: number; keptShare?: number }

export function decisionsByStep(decisions: PastDecision[]): Map<StepId, StepDecisions> {
  const byStep = new Map<StepId, { count: number; confirmed: number; settled: number }>()
  for (const decision of decisions) {
    if (decision.kind !== 'agent') {
      continue
    }
    const tally = byStep.get(decision.step) ?? { count: 0, confirmed: 0, settled: 0 }
    tally.count += 1
    tally.confirmed += decision.status === 'confirmed' ? 1 : 0
    tally.settled += decision.status === 'taken-alone' ? 0 : 1
    byStep.set(decision.step, tally)
  }
  return new Map(
    [...byStep].map(([step, { count, confirmed, settled }]) => [
      step,
      { count, ...(settled > 0 && { keptShare: confirmed / settled }) },
    ]),
  )
}
