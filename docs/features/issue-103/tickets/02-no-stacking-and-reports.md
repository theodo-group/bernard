# A dependent starts from the merge target and reads the reports it depends on

Depends on: 01-config-load-endings

Graph: `ticket`

## Goal

Build the second step of the macro-strategy of ADR-0080: the orchestrator stops stacking tickets, and each step reads the report of every ticket it depends on that ended on `report`. The plan is `docs/features/issue-103/plan.md`, sections 2 and 3.

## Scope

- `packages/orchestrator/src/feature/delivery.ts`, `feature/feature.ts`, `feature/branch.ts`, `ticket/ticket.ts`, `step/step.ts` and their tests: remove `stackOn`, `stackedTooMuch`, `#unmerged`, `stuck`, `stuckReason` and the second name of `startable`/`ready`; `startReadyTickets` no longer sets `error` for a stuck ticket; remove `merged` from `TicketOutput`, the feature context and `TicketContext` where only stacking used it (the gate's `pr.merged` event keeps moving a gate on).
- `ticketBaseBranch(context)` is `perTicketBaseBranch(pipeline) ?? featureBranch`; the doc comment of `branches()` in `request.ts` follows. Rename `stacking.test.ts` to the new rules.
- `reports: { ticket, step }[]` in `TicketInput`/`StepContext`: for each dependency whose graph ends on `report`, its last step (a `reportStepOf(graph)` next to `endingOf`); `feature.ts` computes it when it spawns the ticket; `stepRequest` copies it (omitted when empty).
- `packages/contracts/src/step/step-request.ts`: `reports` with `ticket`, `step` and an optional `handoffDir`.
- `packages/orchestrator/src/describe.ts` and the answer prompt (`answer.ts`): a `reports` bullet (read each `handoffDir`'s `handoff.json`, write nothing in it); `baseBranch` loses "or the ticket it stacks on"; the `graphs` ending text says a dependent starts from the merge target. Update the tests of the rendered prompts.
- `packages/cli/src/runners/dependency-reports.ts` (new, `withDependencyReports`) and its unit test, wired next to `withTicketsHandoff` in `packages/cli/src/session/session.ts`, with `packages/cli/test/steps/dependency-reports.int.test.ts` beside `tickets-handoff.int.test.ts`. For a request with `reports`, it takes the last passed attempt of the dependency's `step`, places its `handoff.json` at the attempt folder of the dependency, and sets each `handoffDir`. A missing report blocks the step before it starts, naming the ticket. `run` and `rejoin` go through it.
- Every file `git grep` finds naming `stackOn`, `stackedTooMuch`, `unmerged`, `stuckReason`, `startable` or a `merged` list of the feature context in `packages/` and `fixtures/` (the CLI's `fresh-start.ts`, `status.ts`, the resume code, the tests and the fixtures included).

## Acceptance criteria

1. `git grep -E 'stackOn|stackedTooMuch|unmerged' packages` finds nothing (check in review).
2. A dependent starts once every dependency is `DONE` and each one that ends on `merge` has its `landed` line (`delivery.test.ts`).
3. A dependent of a ticket that ends on `report` starts from the merge target: the feature's branch, or the pipeline's base branch under `per-ticket`, never a ticket's branch (test).
4. A ticket with two unmerged dependencies is no longer stuck: it waits for both, then starts (test).
5. A ticket whose dependencies end on `merge` and on `report` gets `reports` naming only the `report` one and its last step; with none, `reports` is absent from the request (tests).
6. `withDependencyReports` places the last passed attempt's handoff of the dependency and sets `handoffDir` (unit test); a dependency with no passed report blocks the step with an error naming the ticket (test); a retried report reads the last passed attempt (test).
7. The same decorator serves `rejoin` (test).
8. A gate that receives `pr.merged` still passes; a `merge` after it finds the branch landed (existing test kept).
9. Records written by past runs, with `merged` in a ticket output or the feature context, and their events, still parse and `bernard status` reads them (test on the `merged-records.ts` fixture; `pnpm demo:old-records` scenario unchanged).
10. A step of a ticket without dependencies and a feature downstream behave as before: their requests are unchanged (existing tests pass).
11. `pnpm check` passes.

## Leaves out

- The config load, the default graph and `maintenance`: ticket 1.
- The demo's ticket 5, the docs, the glossary and the IDRs: ticket 3.
- Reading the merges on the forge (#12): a human still records a merge with `bernard resume --merged`.
- Any ADR.
