import { defineConfig, definePrompt, z } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

export default defineConfig({
  harness: 'pi',
  project: { name: 'Fixture', language: 'French' },
  adapters: { forge: { type: 'github' } },
  models: { pi: { balanced: 'anthropic/claude-sonnet-5-5', deep: 'anthropic/claude-opus-5-5' } },
  slots: {
    context: {
      sources: `\`docs/standards/\` (architecture, code style, testing), \`docs/adr/\`, and the glossary in \`CONTEXT.md\`.`,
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
