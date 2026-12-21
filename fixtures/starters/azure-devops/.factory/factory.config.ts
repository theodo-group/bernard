import { defineConfig, definePrompt, z } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

// Every field is described in docs/overlay.md. The ones left out take the core's defaults.
export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Starter', language: 'English' },
  // The env vars whose values never reach a committed record: the harnesses' credentials.
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
  adapters: { forge: { type: 'azure-devops' } },
  slots: {
    checks: {
      command: `\`pnpm check\`, which runs the formatter, the linter, the type-checker and the unit tests.`,
    },
    context: {
      sources: ({ harness }) =>
        `- \`${harness.contextFile}\`: the conventions, the layout and what not to touch.
- \`docs/adr/\`: the decisions.
- \`CONTEXT.md\`: the glossary, with the terms to avoid.`,
    },
    review: {
      detectors: `| Family | Detector | Guarantee |
|---|---|---|
| A type error | \`tsc\` strict | hard |
| Formatting and import order | the formatter in \`pnpm check\` | hard |
| A behaviour a test covers | the unit tests in \`pnpm check\` | only for the cases the tests exercise |`,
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
