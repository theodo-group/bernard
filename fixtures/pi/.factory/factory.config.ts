import { defineConfig, definePrompt, z } from '@theodo/bernard/config'

export default defineConfig({
  harness: 'pi',
  project: { name: 'Fixture', language: 'French' },
  adapters: { forge: { type: 'github' } },
  models: { pi: { balanced: 'anthropic/claude-sonnet-5-5', deep: 'anthropic/claude-opus-5-5' } },
  skills: {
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
