import { z } from 'zod'

export const UsageRunner = z.enum(['coder', 'local'])
export type UsageRunner = z.output<typeof UsageRunner>

export const MachinePlatform = z.enum(['linux', 'macos', 'windows'])
export type MachinePlatform = z.output<typeof MachinePlatform>

const MachineSchema = z.object({
  runner: UsageRunner,
  platform: MachinePlatform,
  method: z.string().min(1),
})

export const UsageSchema = z
  .object({
    durationMs: z.number(),
    inputTokens: z.number().optional(),
    outputTokens: z.number().optional(),
    costUsd: z.number().optional(),
    aiCredits: z.number().optional(),
    cpuMs: z.number().optional(),
    peakMemoryBytes: z.number().optional(),
    machine: MachineSchema.optional(),
  })
  .refine(
    (usage) => (usage.machine !== undefined) === (usage.cpuMs !== undefined || usage.peakMemoryBytes !== undefined),
    { message: 'a machine goes with a CPU time or a peak of memory, and each of them with its machine' },
  )
