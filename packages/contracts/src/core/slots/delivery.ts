import { reviewSlots } from '#contracts/core/slots/review.ts'
import { defineSlots } from '#contracts/prompt/slots.ts'

export const deliverySlots = defineSlots({
  checks: {
    command: ({ harness }) =>
      `The check command documented in \`${harness.contextFile}\`: format, lint, type-check, tests.`,
  },
  context: {
    sources: ({ harness }) =>
      `\`${harness.contextFile}\`, \`README.md\`, and the standards, ADRs and glossary they reference.`,
  },
  feature: {
    documents: ({ paths }) =>
      `The documents the ticket refers to, in \`${paths.features}/<feature>/\`, such as the plan, with its decisions and gotchas and the reference implementations it names.`,
    closes: 'The feature has no issue the forge closes: leave it out.',
  },
  forge: {
    description: ({ forge: { imageUrl, descriptionLimit } }) =>
      [
        imageUrl === undefined
          ? 'An image shows by its URL on the forge.'
          : `An image shows by its URL, \`${imageUrl}\`.`,
        ...(descriptionLimit === undefined ? [] : [`The forge cuts a description at ${descriptionLimit} characters.`]),
      ].join(' '),
  },
  ticket: {
    format: ({ paths }) =>
      `\`${paths.features}/<feature>/tickets/<ticket>-*.md\`, \`<feature>\` and \`<ticket>\` being the request's. It states its goal, its scope (the files and modules it may change) and its numbered acceptance criteria.`,
    sizing: `A feature is one ticket by default. Split only when an element needs a specific ticket graph, or too many architectural layers need to be modified. Documentation such as docs/, IDRs and demo belong to a dedicated ticket.`,
  },
  tickets: {
    documents: ({ paths }) => `Read the feature's documents in \`${paths.features}/<feature>/\`.`,
  },
  tests: {
    writing: `Write each test so that a plausible wrong implementation fails it:

- Assert the exact value the acceptance criterion or the fixtures pin, never one re-derived with the code's own expression, nor only that a mock was called.
- Pick inputs that tell the right implementation from a plausible wrong one: a swapped field, a dropped branch, a missing rounding, a boundary off by one.
- Cover the cases the criterion implies: the empty result, the boundary, the error path, the permission refusal.
- Give a scenario of its own to each branch that carries an acceptance criterion, an error path, or a security or authorization decision.
- One behaviour per test, its title stating that behaviour in the glossary's words: \`rejects a ticket with no acceptance criteria\`, not \`validateTicket\`.
- Follow the testing strategy: the layer each test runs in, the real data it uses, the assertion style.`,
  },
  review: reviewSlots,
  decisionThreshold:
    'Log only what the request and the documents left open and that a person other than you would have chosen differently or would want to know: a choice between two readings of the ticket, a trade-off, an assumption. Never log a choice the code style or a rule of the project settles, or a detail cheap to change.',
})
