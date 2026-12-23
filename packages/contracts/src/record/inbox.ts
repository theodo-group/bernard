import { z } from 'zod'
import { FeatureName, TicketId } from '#contracts/ids.ts'
import { StateName } from '#contracts/step/step.ts'

export const GateAnswerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('gate.approved') }),
  z.strictObject({ type: z.literal('gate.changesRequested'), feedback: z.string().min(1) }),
  z.strictObject({ type: z.literal('pr.merged') }),
])

export const InboxAnswerSchema = z.strictObject({
  feature: FeatureName,
  ticket: TicketId.optional(),
  step: StateName,
  event: GateAnswerSchema,
})
export type InboxAnswer = z.output<typeof InboxAnswerSchema>

export type GateAnswer = z.output<typeof GateAnswerSchema>
