# Contract: an upstream graph may route to DONE

Depends on: none
Graph: ticket

## Goal

`packages/contracts` accepts `DONE` in an upstream graph, checks it with the same `endingProblems` as ticket graphs, and replaces "a `tickets` step is required" with the rule: a graph has a `tickets` step if and only if it reaches `DELIVER`, only `tickets` reaches it, and a graph without `tickets` must reach `DONE`.

## Scope

- `packages/contracts/src/graph-problems.ts`: `terminal` becomes a set of allowed terminals (`DONE`; `DELIVER` and `DONE` for upstream); `isAllowedEdge`, `refusedEdgeMessage`, `loopProblems`, `callProblems`, `wiredExitProblems` follow. Drop the "an upstream graph leaves by DELIVER, not by DONE" message.
- `declaredGraphProblems`: run `endingProblems(expanded)` for upstream too (shared, not copied).
- `packages/contracts/src/upstream-problems.ts`: `ticketsStepProblems` no longer demands the step; `ticketsProblems` gains the if-and-only-if rule (message `an upstream with no "tickets" step must end the feature: a step reaches DONE`, path `['upstream', 'steps']`).
- `packages/contracts/src/pipeline.ts`: add `deliversTickets(pipeline)`; `DEFAULT_UPSTREAM` stays `tickets` alone; a declared `downstream` with no `tickets` is not refused.
- JSDoc of `pipeline-input.ts` for `upstream`.
- Tests: `ending.test.ts`, `graph.test.ts`, `upstream-problems.test.ts`, `config-checks.test.ts`, `pipeline.test.ts`, and any test `git grep` finds naming the removed message.

## Acceptance criteria

- An upstream step with `onPass: 'DONE'` or `onExhausted: 'DONE'` loads, with or without a `tickets` step, when `DONE` follows a `merge` / `ready-for-review` call or a step running the `report` skill.
- An upstream step that leads to `DONE` and is no ending, or a gate before `DONE`, is refused, each refusal naming the step and its path (as for ticket graphs).
- Two different endings in an upstream are refused ("a graph has one ending").
- An upstream with no `tickets` step and no step reaching `DONE` is refused with the message above.
- An upstream with `tickets` that also reaches `DONE` elsewhere loads.
- The example of the issue (`audit` → `audit-review` gate → `report` → `DONE`) loads.
- A segment exit may be wired to `DONE` in an upstream call.
- Existing behaviour kept: only `tickets` reaches `DELIVER`; `DELIVER` is still refused in other graphs; the default upstream (`tickets` alone) still loads; ticket-graph and downstream ending checks give the same results; loops are still detected.
- `deliversTickets` is true iff the upstream has a `tickets` step.

## Leaves out

Orchestrator, CLI, viewer, docs, ADR and demo.
