import { z } from 'zod'
import { PromptRecordSchema } from '#contracts/prompt/prompt.ts'

// Warning: every field falls back on its own, and none reads the schema of a live pipeline: a change to the
// pipeline's shape must not hide the records written before it (ADR-0075).
const text = z.string().optional().catch(undefined)
const flag = z.boolean().optional().catch(undefined)
const count = z.int().min(0)

const RecordedStepSchema = z
  .object({
    gate: flag,
    policy: text,
    parallel: z.array(z.string()).optional().catch(undefined),
    segment: text,
    exits: z.record(z.string(), z.string()).catch({}),
    onPass: text,
    onFail: z
      .union([z.string(), z.record(z.string(), z.string())])
      .optional()
      .catch(undefined),
    onChanges: text,
    onExhausted: text,
    maxFailures: count.optional().catch(undefined),
    handoff: text,
    prompt: PromptRecordSchema.optional().catch(undefined),
    subagents: z.array(z.string()).optional().catch(undefined),
  })
  .catch({ exits: {} })
export type RecordedStep = z.output<typeof RecordedStepSchema>

const StepsSchema = z.record(z.string(), RecordedStepSchema).catch({})

const RecordedGraphSchema = z
  .object({ start: text, steps: StepsSchema, maxFailures: count.catch(2) })
  .catch({ steps: {}, maxFailures: 2 })
export type RecordedGraph = z.output<typeof RecordedGraphSchema>

const SegmentsSchema = z
  .record(z.string(), z.object({ start: text, steps: StepsSchema }).catch({ steps: {} }))
  .catch({})
export type RecordedSegments = z.output<typeof SegmentsSchema>

export const RecordedPipelineSchema = z
  .object({
    upstream: RecordedGraphSchema,
    downstream: RecordedGraphSchema.optional(),
    maxCrashes: count.catch(2),
    delivery: z
      .object({ segments: SegmentsSchema, graphs: z.record(z.string(), RecordedGraphSchema).catch({}) })
      .catch({ segments: {}, graphs: {} }),
  })
  .catch({
    upstream: { steps: {}, maxFailures: 2 },
    maxCrashes: 2,
    delivery: { segments: {}, graphs: {} },
  })
export type RecordedPipeline = z.output<typeof RecordedPipelineSchema>
