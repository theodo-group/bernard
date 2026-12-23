import { z } from 'zod'
import { FeatureName } from '#contracts/ids.ts'

export const RunIdentitySchema = z.object({
  feature: FeatureName,
  command: z.enum(['run', 'resume', 'block']),
  pid: z.number().int(),
  startedAt: z.iso.datetime(),
  startedBy: z.string().min(1).optional(),
})
export type RunIdentity = z.infer<typeof RunIdentitySchema>

// Warning: v0.1.0 and v0.1.1 kept no run.json. Their trace's run.start line names the run's feature, and no pid
// (ADR-0075).
const RunStartLineSchema = z.object({
  at: z.iso.datetime(),
  type: z.literal('run.start'),
  feature: FeatureName,
  resumed: z.literal(true).optional(),
})

export function identityOfRunStart(lines: string[]): RunIdentity | undefined {
  for (const line of lines) {
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      continue
    }
    const parsed = RunStartLineSchema.safeParse(value)
    if (parsed.success) {
      const { at, feature, resumed } = parsed.data
      return { feature, command: resumed ? 'resume' : 'run', pid: 0, startedAt: at }
    }
  }
  return undefined
}
