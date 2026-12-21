import { z } from 'zod'

export const Duration = z.string().regex(/^[1-9]\d*[smh]$/, "a duration such as '90s', '2m' or '1h'")
export type Duration = z.output<typeof Duration>

export const durationMs = (duration: Duration): number =>
  Number.parseInt(duration, 10) * (duration.endsWith('h') ? 3_600_000 : duration.endsWith('m') ? 60_000 : 1000)
