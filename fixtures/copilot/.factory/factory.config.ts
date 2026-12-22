import { defineConfig } from '@theodo/bernard/config'
import { codeReview, coreReviewers } from '@theodo/bernard/prompts'

export default defineConfig({
  harness: 'copilot',
  project: { name: 'Fixture' },
  adapters: { forge: { type: 'github' } },
  models: { copilot: { deep: 'claude-opus-5.5' } },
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
