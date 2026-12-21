import { z } from 'zod'

const OverridableKind = z.enum(['skill', 'agent', 'fragment'])
export type OverridableKind = z.infer<typeof OverridableKind>

export const OverridesSchema = z
  .array(
    z.strictObject({
      kind: OverridableKind,
      name: z.string().min(1),
      reason: z.string().min(1),
    }),
  )
  .default([])
