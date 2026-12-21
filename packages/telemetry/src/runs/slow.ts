import type { StepBaseline } from './summary.ts'

const SLOW = { warn: 1, alarm: 2 }

export function slowOf({
  elapsedMs,
  baseline,
}: {
  elapsedMs: number
  baseline: Pick<StepBaseline, 'p90Ms'> | undefined
}): 'warn' | 'alarm' | undefined {
  if (baseline === undefined) {
    return undefined
  }
  if (elapsedMs > SLOW.alarm * baseline.p90Ms) {
    return 'alarm'
  }
  return elapsedMs > SLOW.warn * baseline.p90Ms ? 'warn' : undefined
}
