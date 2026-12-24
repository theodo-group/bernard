import { fillSlots } from '@theodo/bernard/config'
import { checks } from './checks.ts'

const quoted = checks.map((check) => `\`${check}\``)

export const slots = fillSlots({
  checks: {
    command: `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}.
Only run the integration tests you touched or must fix, \`pnpm test:int <path>\`: the \`int-tests\` step runs the whole suite, then its red files again, one at a time. An integration file red on a timeout, which the branch's diff does not explain, is therefore no cause to block: once you have checked that the branch did not cause it, pass, and \`int-tests\` decides.`,
  },
  context: {
    sources: `- \`CLAUDE.md\`: the project stage and its principles.
- \`README.md\`: what the factory is, and its commands.
- \`CONTRIBUTING.md\`: the repo's layout, the boundaries between the packages, the checks to run, \`cliProject\`, with which an integration test drives \`bernard run\`, and § Tests: how a test is named and built. A criterion about what \`bernard run\` does is proven through \`bernard run\`, not by a test of each part it wires.
- \`CONTEXT.md\`: the index of the vocabulary, with the terms to avoid. The terms live in \`docs/glossary/\`: read the section you need, and cite \`docs/glossary/<section>.md § <term>\`.
- \`packages/contracts/src/core/slots/review.ts\`, the slot \`review.tests.criteria\`: what code review demands of a test: each branch of the code under test, a condition, an early return, a caught error or a refusal, reached by a scenario of its own, and assertions that prove all an acceptance criterion and a title promise.
- \`docs/idr/\`: the rules of how the factory is built today, by subject. Code follows them.
- \`docs/adr/\`: the decisions and their reasons, as a dated log. One that is \`Superseded\` no longer holds. Only the \`plan\` step writes an ADR: a decision that deserves one makes this step return \`blocked\`, naming the decision. TODO: until each subject has its IDR, its ADRs still hold the rules.
- \`core/README.md\`: the format and writing rules for core content.
- \`SECTIONS\` in \`packages/docs/.vitepress/config.ts\`: the pages of the documentation site.`,
  },
  feature: {
    closes:
      "Write `Closes #<number>`, the number of the feature's issue of `theodo-group/bernard`, such as `Closes #331` for the feature `issue-331`: GitHub closes it when the feature's pull request merges. The description must hold it.",
  },
  ticket: {
    format: ({ paths }) =>
      `A ticket is an issue of \`theodo-group/bernard\`, and its feature is named after the issue's number, such as \`issue-331\` for #331: read it with \`gh issue view <number> --comments\`. Its body states the goal, scope and acceptance criteria. The \`plan\` step's output lives in \`${paths.features}/<feature>/\`.`,
  },
  review: {
    detectors: `| Family | Detector | Guarantee |
|---|---|---|
| A type error, including an unchecked index access | \`tsc\` strict with \`noUncheckedIndexedAccess\` | hard |
| A non-null assertion (\`!\`) or an unsafe type assertion (\`as\`) | Biome \`noNonNullAssertion\`, \`noUnsafeTypeAssertion\` | hard |
| A barrel file or an \`export *\` | Biome \`noBarrelFile\`, \`noReExportAll\` | hard |
| Formatting and import order | Biome formatter and \`organizeImports\` | hard |
| A file that no production source consumes | \`knip --production\` | hard |
| An export or a type that no production source consumes | \`knip --production\` | baseline: the files listed under \`ignoreIssues\` in \`knip.json\` |
| A new file in a folder of more than 12 files | \`pnpm check folder-size\` | hard |
| A generated file that no longer matches the config | \`pnpm check sync\` | hard |
| A \`docs/pipeline.md\` that no longer matches the state machines | \`pnpm check docs\` | hard |
| A dead link, or a markdown file neither a page of the documentation site nor declared as none | \`pnpm check site\` | hard |`,
    generated:
      '`.claude/agents,.claude/skills,fixtures/claude-code/.claude,fixtures/copilot/.github,fixtures/pi/.pi,fixtures/starters/azure-devops/.claude,fixtures/starters/github/.claude,fixtures/starters/gitlab/.claude`, the copies `bernard sync` renders from the skills the configs declare.',
  },
})
