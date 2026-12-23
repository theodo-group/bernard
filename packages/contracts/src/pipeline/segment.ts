import { z } from 'zod'
import { DeclaredStepId, KebabCase } from '#contracts/ids.ts'
import { SegmentStepSchema } from '#contracts/step/step.ts'

const SegmentSchema = z.strictObject({
  start: DeclaredStepId,
  exits: z
    .array(KebabCase)
    .min(1)
    .refine((exits) => new Set(exits).size === exits.length, { message: 'exits must be unique' }),
  steps: z.record(KebabCase, SegmentStepSchema),
})
export type Segment = z.output<typeof SegmentSchema>

export const SegmentsSchema = z.record(KebabCase, SegmentSchema).default({})
export type Segments = z.output<typeof SegmentsSchema>
