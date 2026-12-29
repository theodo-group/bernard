import type { Format } from '#viewer/src/format-for.ts'
import type { Usage } from './trace.ts'

/**
 * The usage of `attempts`, each field summed over the attempts that report it, absent when none does. It carries no
 * peak of memory: attempts of different machines are not comparable, and the peak of a run is `runPeaks`'.
 */
export function usageOf(attempts: { usage?: Usage | undefined }[]): Usage | undefined {
  const sum = (field: 'inputTokens' | 'outputTokens' | 'costUsd' | 'aiCredits' | 'cpuMs') => {
    const values = attempts.flatMap((a) => a.usage?.[field] ?? [])
    return values.length > 0 ? values.reduce((total, value) => total + value, 0) : undefined
  }
  const durations = attempts.flatMap((a) => a.usage?.durationMs ?? [])
  if (durations.length === 0) {
    return undefined
  }
  const fields = {
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    costUsd: sum('costUsd'),
    aiCredits: sum('aiCredits'),
    cpuMs: sum('cpuMs'),
  }
  return {
    durationMs: durations.reduce((total, value) => total + value, 0),
    ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
  }
}

/**
 * A usage, as the words of what it reports: tokens, dollars, AI credits, CPU time and peak of memory. Empty when it
 * reports none.
 */
export function usageLabel(usage: Usage | undefined, format: Format): string {
  if (usage === undefined) {
    return ''
  }
  const { tokens, money, aiCredits } = format
  const tokenCount =
    usage.inputTokens === undefined && usage.outputTokens === undefined
      ? undefined
      : (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
  return [
    tokenCount === undefined ? '' : tokens(tokenCount),
    money(usage.costUsd),
    aiCredits(usage.aiCredits),
    machineUsageLabel(usage, format),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function machineUsageLabel(usage: Usage | undefined, { cpuTime, memory }: Format): string {
  return [cpuTime(usage?.cpuMs), usage?.peakMemoryBytes === undefined ? '' : `peak ${memory(usage.peakMemoryBytes)}`]
    .filter(Boolean)
    .join(' · ')
}
