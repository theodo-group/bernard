import type { TraceEvent } from './trace.ts'

const isLine = (value: unknown): value is TraceEvent =>
  typeof value === 'object' &&
  value !== null &&
  'type' in value &&
  typeof value.type === 'string' &&
  'at' in value &&
  typeof value.at === 'string'

export function parseLine(line: string): { event: TraceEvent; at: Date } | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return undefined
  }
  if (!isLine(parsed)) {
    return undefined
  }
  const at = new Date(parsed.at)
  if (Number.isNaN(at.getTime())) {
    return undefined
  }
  return { event: parsed, at }
}
