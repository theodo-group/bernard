import { z } from 'zod'
import { AgentDecisionSchema } from '#contracts/handoffs/handoff.ts'

export const GATE_EVENTS = ['gate.approved', 'gate.changesRequested', 'pr.merged', 'step.completed'] as const

export const WaitingSchema = z.discriminatedUnion('on', [
  z.object({ on: z.literal('human'), step: z.string(), accepts: z.array(z.enum(GATE_EVENTS)) }),
  z.object({ on: z.literal('answers'), step: z.string(), decisions: z.array(AgentDecisionSchema) }),
  z.object({
    on: z.literal('retry'),
    step: z.string(),
    error: z.string().optional(),
    reason: z.string().optional(),
    restored: z.array(z.string()).optional(),
    graph: z.string().optional(),
    retrySteps: z.array(z.string()).optional(),
  }),
])
export type Waiting = z.output<typeof WaitingSchema>

/** An actor's snapshot, without the pipeline every context repeats. */
export const SnapshotSchema = z.object({
  status: z.string(),
  value: z.unknown(),
  context: z.unknown(),
  waiting: WaitingSchema.optional(),
})
export type Snapshot = z.output<typeof SnapshotSchema>
