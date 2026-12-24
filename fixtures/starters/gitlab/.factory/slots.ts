import { fillSlots } from '@theodo/bernard/config'

export const slots = fillSlots({
  checks: {
    command: `\`pnpm check\`, which runs the formatter, the linter, the type-checker and the unit tests.`,
  },
  context: {
    sources: ({ harness }) =>
      `- \`${harness.contextFile}\`: the conventions, the layout and what not to touch.
- \`docs/adr/\`: the decisions.
- \`CONTEXT.md\`: the glossary, with the terms to avoid.`,
  },
})
