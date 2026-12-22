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
  review: {
    detectors: `| Family | Detector | Guarantee |
|---|---|---|
| A type error | \`tsc\` strict | hard |
| Formatting and import order | the formatter in \`pnpm check\` | hard |
| A behaviour a test covers | the unit tests in \`pnpm check\` | only for the cases the tests exercise |`,
  },
})
