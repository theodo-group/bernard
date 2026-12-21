import { defineConfig, definePrompt, z } from '@theodo/bernard/config'

// Every field is described in docs/overlay.md. The ones left out take the core's defaults.
export default defineConfig({
  harness: 'claude-code',
  project: { name: 'Starter', language: 'English' },
  // The env vars whose values never reach a committed record: the harnesses' credentials.
  paths: { features: 'docs/features', scratch: 'tmp/factory' },
  adapters: { forge: { type: 'azure-devops' } },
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
