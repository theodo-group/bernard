import { z } from 'zod'
import { DEFAULT_HANDOFF } from '#contracts/handoff.ts'

const MAX_CHANGES = 3

export const RUNS_TO_EXPIRE = 3

const RANK = z
  .enum(['major', 'minor'])
  .describe(
    'Major when among the causes, or for the usage lens the steps, behind about 80% of the total of their lens, minor otherwise.',
  )

const CAUSE = {
  lens: z
    .enum(['failures', 'usage'])
    .describe(
      'The lens that found the cause: `failures` for the failures of the records, `usage` for the usage of the steps.',
    ),
  key: z
    .string()
    .min(1)
    .describe(
      "The cause's `key` in the digest, such as `failure:validate:acceptance-gap`, or `usage:<step>` for the usage lens.",
    ),
  id: z.string().min(1).describe('The label of the cause a human reads.'),
  rank: RANK,
  cost: z
    .string()
    .min(1)
    .describe(
      'What the cause cost in the records: its attempts, crashes or human rounds lost, in how many features, or for the usage lens the minutes or dollars a step took, in how many attempts, and the median and highest CPU time and peak of memory of its attempts, each with the runner, platform and method of its row in `machines`, rows never mixed.',
    ),
  change: z
    .string()
    .min(1)
    .describe(
      'In a few words: what the overlay change does, what the drafted issue asks, the commit the cause waits on, or why no action.',
    ),
} satisfies z.ZodRawShape

const WEIGHED = {
  tradeoff: z
    .string()
    .min(1)
    .describe(
      'What the change costs: the context it adds to the sessions of each step that reads it, the steps or tickets it adds, the risk it takes.',
    ),
  expectedGain: z.string().min(1).describe('What should drop once it lands.'),
  watch: z
    .string()
    .min(1)
    .describe(
      "What the next digest shows if it worked, such as the cause's `key` followed up `resolved` in the next digest.",
    ),
} satisfies z.ZodRawShape

const AWAITED = {
  commit: z.string().min(1).describe('The commit the cause waits on.'),
  since: z.iso.datetime().describe("The commit's date, an ISO 8601 date and time: the follow-up counts from it."),
} satisfies z.ZodRawShape

function causeEntries<Cause extends typeof CAUSE, Issue extends z.ZodType>(cause: Cause, issue: Issue) {
  return z.array(
    z.discriminatedUnion('action', [
      z.strictObject({
        ...cause,
        action: z.literal('changed'),
        files: z.array(z.string().min(1)).describe('The files of `.factory/` the change touches.'),
        ...WEIGHED,
      }),
      z.strictObject({ ...cause, action: z.literal('issue'), issue, ...WEIGHED }),
      z.strictObject({ ...cause, action: z.literal('fixed'), ...AWAITED, watch: WEIGHED.watch }),
      z.strictObject({ ...cause, action: z.literal('unproven'), ...AWAITED, ...WEIGHED }),
      z.strictObject({
        ...cause,
        action: z.literal('none'),
        reason: z
          .enum(['minor', 'cap', 'expired'])
          .describe(
            `Why no action: a minor cause, a major one past the cap of ${MAX_CHANGES} changes, or a follow-up not proven after ${RUNS_TO_EXPIRE} runs.`,
          ),
      }),
    ]),
  )
}

const CAUSES = causeEntries(
  CAUSE,
  z.strictObject({
    title: z.string().min(1).describe('The title of the drafted issue, or of the issue it adds to.'),
    number: z
      .int()
      .positive()
      .optional()
      .describe('The open issue whose description the draft adds to; absent for a new issue.'),
  }),
)

export const OPTIMISE_HANDOFF = {
  ...DEFAULT_HANDOFF,
  causes: CAUSES.superRefine((causes, ctx) => {
    let changed = 0
    for (const [index, cause] of causes.entries()) {
      if (cause.action === 'changed') {
        changed += 1
      }
      if (cause.action !== 'none') {
        continue
      }
      if (cause.reason === 'minor' && cause.rank !== 'minor') {
        ctx.addIssue({ code: 'custom', message: 'a major cause cannot end `none` for being minor', path: [index] })
      }
      if (cause.reason === 'cap' && changed < MAX_CHANGES) {
        ctx.addIssue({
          code: 'custom',
          message: `a cause ends \`none\` past the cap only after ${MAX_CHANGES} \`changed\` causes`,
          path: [index],
        })
      }
    }
  }).describe('One entry per cause of the digest, in the order of the ranking.'),
} satisfies z.ZodRawShape

export const OptimiseFileSchema = z.strictObject({
  analysedAt: z.iso
    .datetime()
    .describe(
      'When the run analysed the feature: the same in every file of the run, since the digest counts the runs by their distinct `analysedAt`.',
    ),
  causes: causeEntries(
    {
      ...CAUSE,
      summary: z.string().min(1).describe('The root cause.'),
    },
    z.union([
      z.strictObject({ title: z.string().min(1), body: z.string().min(1) }),
      z.strictObject({ number: z.int().positive(), addition: z.string().min(1) }),
    ]),
  ),
})
