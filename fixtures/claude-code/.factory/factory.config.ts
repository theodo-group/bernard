import { defineConfig, definePrompt, z } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Fixture', language: 'French' },
  adapters: { forge: { type: 'github' } },
  slots: {
    checks: {
      command: `\`pnpm check\`, which runs the formatter, the linter, the type-checker and the unit tests.`,
    },
    review: {
      detectors: `| Family | Detector | Guarantee |
|---|---|---|
| An export, a type or a file that nothing consumes | \`knip\` | hard |
| A circular import that survives to runtime | \`dependency-cruiser\` \`no-circular\` | hard |`,
    },
  },
  skills: {
    'code-review': {
      description:
        'Review the current change with three specialist reviewers (quality, security and bugs, tests) and merge their findings into one review handoff. Read-only.',
      prompt: codeReview(),
      subagents: coreReviewers,
      argumentHint: '[base-ref]',
      disableModelInvocation: true,
    },
    plan: {
      description: 'Plan a feature with the developer, in its `plan.md`.',
      prompt: definePrompt(
        z.strictObject({}),
        (_params, { paths }) =>
          `Plan the feature with the developer, then write its plan to \`${paths.features}/<feature>/plan.md\`: its goal, the approach, the files and modules it changes, the decisions taken and why, and how each acceptance criterion is checked. Ask the developer what the codebase leaves open.`,
      )(),
      disableModelInvocation: true,
    },
  },
})
