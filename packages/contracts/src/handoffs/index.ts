import type { z } from 'zod'
import { DEFAULT_HANDOFF } from '#contracts/handoff.ts'
import { APPLY_REVIEW_HANDOFF } from './apply-review.ts'
import { CODE_REVIEW_HANDOFF } from './code-review.ts'
import { DESCRIBE_HANDOFF } from './describe.ts'
import { HYGIENE_HANDOFF } from './hygiene.ts'
import { IMPLEMENT_HANDOFF } from './implement.ts'
import { OPTIMISE_HANDOFF } from './optimise.ts'
import { VALIDATE_HANDOFF } from './validate.ts'

export type Handoffs = Record<string, z.ZodRawShape>

export const CORE_HANDOFFS: Handoffs = {
  implement: IMPLEMENT_HANDOFF,
  validate: VALIDATE_HANDOFF,
  'code-review': CODE_REVIEW_HANDOFF,
  'apply-review': APPLY_REVIEW_HANDOFF,
  optimise: OPTIMISE_HANDOFF,
  hygiene: HYGIENE_HANDOFF,
  prepare: DEFAULT_HANDOFF,
  describe: DESCRIBE_HANDOFF,
  'ci-fix': DEFAULT_HANDOFF,
  report: DEFAULT_HANDOFF,
}
