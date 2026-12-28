import { ciFix } from '#contracts/core/prompts/ci-fix.ts'
import { prepare } from '#contracts/core/prompts/prepare.ts'
import { agent } from '#contracts/step/step-input.ts'
import { MERGE, READY_FOR_REVIEW } from './ending.ts'
import type { SegmentInput } from './pipeline-input.ts'
import { type Segments, SegmentsSchema } from './segment.ts'

/**
 * The core's `merge` segment, which lands a branch on its merge target (IDR steps-and-endings): `prepare` commits the
 * change, `land` runs `bernard merge`, and a red CI goes through `ci-fix`. Its exit is `merged`.
 *
 * To change one step, declare a segment named `merge` in `segments` and spread this one, down to the step:
 *
 * ```ts
 * merge: {
 *   ...MERGE_SEGMENT,
 *   steps: { ...MERGE_SEGMENT.steps, land: { ...MERGE_SEGMENT.steps.land, timeout: '30m' } },
 * }
 * ```
 *
 * A step runs a `command` or a `script`, never both: to run a script, leave `command` out of the spread.
 */
export const MERGE_SEGMENT = {
  start: 'prepare',
  exits: ['merged'],
  steps: {
    prepare: agent(prepare(), { onPass: 'land', takes: ['optimise'] }),
    land: {
      command: 'bernard merge',
      onPass: 'merged',
      onFail: { conflict: 'prepare', uncommitted: 'prepare', 'ci-red': 'ci-fix' },
    },
    'ci-fix': agent(ciFix(), { onPass: 'land' }),
  },
} satisfies SegmentInput

/**
 * The core's `ready-for-review` segment, which opens a branch's pull request and makes it ready for the team
 * (IDR steps-and-endings): `describe` runs the `prepare` prompt, which commits the change and writes the description its handoff asks for, `publish` runs
 * `bernard ready-for-review`, and a red CI goes through `ci-fix`. Its exit is `ready`.
 *
 * To change one step, declare a segment named `ready-for-review` in `segments` and spread this one, down to the step,
 * as for `MERGE_SEGMENT`.
 */
export const READY_FOR_REVIEW_SEGMENT = {
  start: 'describe',
  exits: ['ready'],
  steps: {
    describe: agent(prepare(), { onPass: 'publish', takes: ['optimise'] }),
    publish: {
      command: 'bernard ready-for-review',
      onPass: 'ready',
      onFail: { conflict: 'describe', uncommitted: 'describe', 'ci-red': 'ci-fix' },
    },
    'ci-fix': agent(ciFix(), { onPass: 'publish' }),
  },
} satisfies SegmentInput

export const SYNC = 'sync'

/**
 * The core's `sync` segment, which brings the feature's working copy up to date with its branch on origin, where the
 * tickets landed, before the feature's downstream reads it or pushes it: `pull` runs `bernard pull`, and a conflict or
 * uncommitted work goes through `prepare`. Its exit is `synced`.
 *
 * To change one step, declare a segment named `sync` in `segments` and spread this one, down to the step, as for
 * `MERGE_SEGMENT`.
 */
export const SYNC_SEGMENT = {
  start: 'pull',
  exits: ['synced'],
  steps: {
    pull: {
      command: 'bernard pull',
      onPass: 'synced',
      onFail: { conflict: 'prepare', uncommitted: 'prepare' },
    },
    prepare: agent(prepare(), { onPass: 'pull' }),
  },
} satisfies SegmentInput

export const DEFAULT_SEGMENTS: Segments = SegmentsSchema.parse({
  [MERGE]: MERGE_SEGMENT,
  [READY_FOR_REVIEW]: READY_FOR_REVIEW_SEGMENT,
  [SYNC]: SYNC_SEGMENT,
})

export const withDefaultSegments = (segments: Segments): Segments => ({ ...DEFAULT_SEGMENTS, ...segments })
