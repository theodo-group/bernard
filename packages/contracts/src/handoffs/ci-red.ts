import { z } from 'zod'

const FAILED_CHECKS_HANDOFF = {
  failedChecks: z.array(
    z.strictObject({
      name: z.string().min(1),
      state: z.string().min(1),
      link: z.string(),
    }),
  ),
} satisfies z.ZodRawShape

export const CiRedHandoffSchema = z.strictObject(FAILED_CHECKS_HANDOFF)
