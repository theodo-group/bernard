import { z } from 'zod'

export const COMMAND_EXIT = { blocked: 75, notExecutable: 126, notFound: 127, timedOut: 124, signalBase: 128 } as const

export const CommandAnswerSchema = z.strictObject({
  failureClass: z.string().min(1).optional(),
  handoff: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
})
export type CommandAnswer = z.infer<typeof CommandAnswerSchema>
