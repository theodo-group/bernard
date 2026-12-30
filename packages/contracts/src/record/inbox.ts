import { z } from 'zod'
import { FeatureName, StepId, TicketId } from '#contracts/ids.ts'
import { StateName } from '#contracts/step/step.ts'

export const InboxEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('gate.approved') }),
  z.strictObject({ type: z.literal('gate.changesRequested'), feedback: z.string().min(1) }),
  z.strictObject({ type: z.literal('pr.merged') }),
  z.strictObject({ type: z.literal('retry'), from: StepId.optional() }),
])

export const InboxAnswerSchema = z.strictObject({
  feature: FeatureName,
  ticket: TicketId.optional(),
  step: StateName,
  event: InboxEventSchema,
})
export type InboxAnswer = z.output<typeof InboxAnswerSchema>

export type InboxEvent = z.output<typeof InboxEventSchema>
