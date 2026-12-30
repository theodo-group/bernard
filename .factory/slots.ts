import { fillSlots } from '@theodo/bernard/config'
import { checks } from './checks.ts'

const quoted = checks.map((check) => `\`${check}\``)

export const slots = fillSlots({
  checks: {
    command: `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}.
Only run the integration tests you touched or must fix, \`pnpm test:int <path>\`, plus those that drive the commands or modules your diff changes (\`cliProject\` tests for a change under \`packages/cli\`): the whole suite runs after you, and a red file there costs a \`ci-fix\` round.`,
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
  tickets: {
    documents: ({ paths }) =>
      `Read the feature's documents in \`${paths.features}/<feature>/\`. This project declares several ticket graphs: name one in \`graph\` on every ticket, or the step fails. Return every ticket you wrote in \`tickets\`, one entry each. A ticket's \`trackerKey\` is the key of the tracker issue created for that ticket, never the feature's own issue: leave it out when there is none.`,
  },
  tests: {
    writing: `Write tests that survive mutation testing: each plausible mutant of your code fails one.

- **Cases**: equivalence partitioning and boundary value analysis, with branch coverage: each condition, early return, caught error and refusal has a scenario of its own.
- **Test oracle**: literal values from the acceptance criterion or the fixtures, never re-derived from the code, nor only a mock's calls.
- **BDD titles**: one behaviour per test, named in the glossary's words.
- **Test pyramid**: the layer, real data and assertion style the testing strategy sets.

Before the handoff, check the requirements traceability, from each acceptance criterion as the ticket words it, edge cases included, to the test that proves it. Then self-review your diff for null safety, off-by-one errors, time zones, rounding, stale state, swallowed errors, race conditions and sequential timeouts that overrun their budget. For each test that orders or times events, find the code that emits them and when, a periodic tick included, and anchor the assertion on what that code does.`,
  },
  ticket: {
    format: ({ paths }) =>
      `A ticket is an issue of \`theodo-group/bernard\`, and its feature is named after the issue's number, such as \`issue-331\` for #331: read it with \`gh issue view <number> --comments\`. Its body states the goal, scope and acceptance criteria. The \`plan\` step's output lives in \`${paths.features}/<feature>/\`.`,
  },
  review: {
    generated:
      '`.claude/agents,.claude/skills,fixtures/claude-code/.claude,fixtures/copilot/.github,fixtures/pi/.pi,fixtures/starters/azure-devops/.claude,fixtures/starters/github/.claude,fixtures/starters/gitlab/.claude`, the copies `bernard sync` renders from the skills the configs declare.',
  },
})
