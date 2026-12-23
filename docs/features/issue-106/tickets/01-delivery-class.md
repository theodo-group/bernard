# One Delivery class decides which tickets are delivered, ready or stacked

Depends on: none

Graph: `ticket`

## Goal

Add `Delivery` in `packages/orchestrator/src/delivery.ts`, which owns the rules of which tickets are delivered, ready, stacked on which ticket, dependent on another, or waiting for which dependencies. Move `feature.ts`, `fresh-start.ts` and `status.ts` onto it, and make `bernard status` name a dependency done but not landed as what a ticket waits for. The plan is `docs/features/issue-106/plan.md`.

## Scope

- `packages/orchestrator/src/delivery.ts` (new) and `packages/orchestrator/src/delivery.test.ts` (new).
- `packages/orchestrator/src/feature.ts`: `allTicketsDone` and `startReadyTickets` ask `Delivery`.
- `packages/orchestrator/src/fresh-start.ts`: `startedDependents` and `freshStartOf` ask `Delivery`. Check by `git grep` who imports `startedDependents` (the CLI's `fresh-start.ts`, `resume.ts`, the tests) before moving or renaming it, and update every file naming it.
- `packages/orchestrator/src/status.ts`: `done` state and `after` ask `Delivery`. Update `status.test.ts`.
- `docs/idr/steps-and-endings.md`: say that `bernard status` shows a ticket waiting for a dependency done but not yet landed. Align `docs/glossary/` and `CONTEXT.md` wording on "delivered" and "landed" if it differs.
- `demo/README.md` and the demo scripts need no entry: an internal refactor and a status fix. Verify by `git grep` that nothing there names the changed code.

## Acceptance criteria

1. `Delivery` is built from a `FeatureContext` where a rule is needed and is never stored in the context, snapshots, records or traces (test: the context stays plain data, JSON round-trips).
2. A ticket is delivered when done and, if its graph ends on `merge`, landed (tests: landing graph, non-landing graph, unknown id).
3. A dependency done and not landed: not delivered, its dependent is not ready, `waitingFor` lists it (test).
4. `ready` excludes started tickets and tickets with an undelivered dependency (test).
5. `stackOn` and the stuck rule keep today's results for tickets that land (stuck above 0 unmerged dependencies) and that do not (stuck above 1), with the same error message in `feature.ts` (tests).
6. `allDelivered` is true only when every ticket is delivered (test).
7. `dependents` is transitive and cycle-safe (test).
8. `feature.ts`, `fresh-start.ts` and `status.ts` read none of `done`, `merged`, `landed` and `ticketLands` outside `delivery.ts` (grep in review, typecheck and lint pass).
9. `bernard status` lists a done-not-landed dependency in a dependent's `after` (new `status.test.ts` case); before it listed none.
10. Everything else behaves as before: the existing tests of `feature`, `status` and fresh-start (orchestrator and CLI) pass unchanged, spawn inputs and error messages stay identical.

## Leaves out

- Any ADR.
- Changing the shape of `FeatureContext`, snapshots, records or traces.
- Any other behaviour change of `status` or of the start of tickets.
