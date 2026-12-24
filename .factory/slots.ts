import { fillSlots } from '@theodo/bernard/config'
import { checks } from './checks.ts'

const quoted = checks.map((check) => `\`${check}\``)

export const slots = fillSlots({
  checks: {
    command: `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}.
Only run the integration tests you touched or must fix, \`pnpm test:int <path>\`: the whole suite runs after you.`,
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
      `Read the feature's documents in \`${paths.features}/<feature>/\`. This project declares several ticket graphs: name one in \`graph\` on every ticket, or the step fails.`,
  },
  tests: {
    writing: `Write each test so that a plausible wrong implementation fails it:

- Assert the exact value the acceptance criterion or the fixtures pin, never one re-derived with the code's own expression, nor only that a mock was called.
- Pick inputs that tell the right implementation from a plausible wrong one: a swapped field, a dropped branch, a missing rounding, a boundary off by one.
- Cover the cases the criterion implies: the empty result, the boundary, the error path, the permission refusal.
- Give a scenario of its own to each branch that carries an acceptance criterion, an error path, or a security or authorization decision.
- Before the handoff, take each acceptance criterion of the ticket in turn and name the test that proves it as the ticket words it, its edge cases included: a criterion no test proves is not met, and \`validate\` sends the ticket back for it.
- Before the handoff, list each condition, early return, caught error and refusal of the code you wrote, and check that a test reaches each one on its own and asserts its outcome: code review sends the ticket back for each one missing.
- Before the handoff, re-read your diff for the failures code review hunts: absent values, boundaries, dates, numbers, state, error paths, concurrency, and time budgets (grace periods, timeouts) that do not add up when two of them run one after the other.
- One behaviour per test, its title stating that behaviour in the glossary's words: \`rejects a ticket with no acceptance criteria\`, not \`validateTicket\`.
- Follow the testing strategy: the layer each test runs in, the real data it uses, the assertion style.`,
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
