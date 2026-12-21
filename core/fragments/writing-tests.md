Write each test so that a plausible wrong implementation fails it:

- Assert the exact value the acceptance criterion or the fixtures pin, never one re-derived with the code's own expression, nor only that a mock was called.
- Pick inputs that tell the right implementation from a plausible wrong one: a swapped field, a dropped branch, a missing rounding, a boundary off by one.
- Cover the cases the criterion implies: the empty result, the boundary, the error path, the permission refusal.
- Give a scenario of its own to each branch that carries an acceptance criterion, an error path, or a security or authorization decision.
- One behaviour per test, its title stating that behaviour in the glossary's words: `rejects a ticket with no acceptance criteria`, not `validateTicket`.
- Follow the testing strategy: the layer each test runs in, the real data it uses, the assertion style.