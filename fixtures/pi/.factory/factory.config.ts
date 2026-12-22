import { defineConfig } from '@theodo/bernard/config'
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
  },
})
