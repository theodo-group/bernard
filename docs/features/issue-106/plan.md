# Plan: one `Delivery` class decides which tickets are delivered, ready or stacked (#106)

No ADR: an implementation detail, as the issue says. If a rule needs stating, it goes in the IDR `docs/idr/steps-and-endings.md`, which already mentions landing.

## Approach

Add `packages/orchestrator/src/delivery.ts` with a `Delivery` class, built from a `FeatureContext` where a rule is needed (`new Delivery(context)`) and never stored in it: snapshots, records and traces keep plain data. It reads `tickets`, `started`, `done`, `merged`, `landed` and `pipeline.delivery` (through `ticketLands`). Its helpers are private.

Public surface (names final unless the code asks otherwise):

- `isDone(id)`: the ticket is in `done`.
- `isStarted(id)`: the ticket is in `started`.
- `isDelivered(id)`: done and, when its graph ends on `merge` (`ticketLands`), landed. Unknown id: done only (as today's `delivered`).
- `allDelivered()`: every ticket delivered (today's `allTicketsDone`; same result as `done.length === tickets.length && every landed-if-lands`).
- `ready()`: tickets not started whose dependencies are all delivered.
- `stackOn(ticket)`: the unmerged dependency a ticket stacks on (first of `unmerged`), or `undefined`.
- `stuck()` / `startable()`: ready tickets split by "stacked too much" (unmerged dependencies > 0 for a ticket that lands, > 1 otherwise), plus `stuckReason(ticket)` for the existing error message, so `feature.ts` keeps its text.
- `dependents(ticket)`: the transitive dependents of a ticket (today's walk in `startedDependents`), and `startedDependents(ticket)` on top.
- `waitingFor(ticket)`: the dependencies not yet delivered (a dependency done but not landed counts).

## Files

1. `delivery.ts` (new) and `delivery.test.ts` (new, in `packages/orchestrator/src/`, as the neighbours).
2. `feature.ts`: `allTicketsDone` guard calls `new Delivery(context).allDelivered()`; `startReadyTickets` replaces `lands`, `delivered`, `ready`, `unmerged`, `stackedTooMuch` with `Delivery` calls. Spawn input and error messages stay byte-identical. The `ticketLands` import leaves `feature.ts` if no longer used.
3. `fresh-start.ts`: `startedDependents` and `freshStartOf` use `Delivery` (`dependents`, `isDone`, `isStarted`, ticket existence). `startedDependents` stays exported only if another file imports it; otherwise it becomes a `Delivery` method (check with grep).
4. `status.ts`: `featureView` uses `isDone` for the `done` state and `waitingFor` for `after`.
5. Docs: add a line to `docs/idr/steps-and-endings.md` (or the IDR of the status/readiness subject found there) saying `bernard status` shows a ticket waiting for a dependency done but not yet landed. Check `docs/glossary/` and `CONTEXT.md` for "delivered", "landed" wording and align; add nothing if already right.
6. Demo: this is an internal refactor plus a status fix, no new factory feature. `demo/README.md` needs no new entry; if `pnpm demo:replay` already shows a `not started` ticket, nothing changes. Verify by grep and say so in the PR.

## Decisions

- Class over free functions: the issue asks for it; a context is the one input of every rule.
- Built on demand, not stored: keeps xstate context serialisable and records readable (CLAUDE.md: past runs stay readable).
- `after` in `status.ts` becomes "not delivered" rather than "not done": this is the intended fix, the only behaviour change. A ticket waiting only for an unlanded dependency now lists it; before it listed `[]`.
- Error message text for stuck tickets stays in `feature.ts` logic via a `Delivery` helper, to keep behaviour and existing tests unchanged.
- No new comments except those moved with their rule (ADR-0041 warnings stay next to the rule in `delivery.ts`).

## Acceptance criteria

- `feature.ts`, `fresh-start.ts`, `status.ts` ask `Delivery`: checked by grep that none of them reads `.done`, `.merged`, `.landed` (or `ticketLands`) of the context outside `delivery.ts`, and by `pnpm` typecheck/lint.
- `bernard status` names a done-not-landed dependency in `after`: a new case in `status.test.ts` (a ticket ending on `merge` done, not landed; its dependent shows `after: [dep]`).
- Everything else behaves as before: the existing `feature.test.ts`, `status.test.ts`, fresh-start tests pass unchanged.
- Unit tests of `Delivery` in `delivery.test.ts`: delivered (done, landing graph or not), a dependency done and not landed (not delivered, dependent not ready, `waitingFor` lists it), ready excludes started, `stackOn` / stuck for landing and non-landing tickets, `allDelivered`, `dependents` transitive and cycle-safe.

## Order (the issue's macro-strategy)

1. `Delivery` + tests. 2. Move `feature.ts`, then `fresh-start.ts`, no behaviour change. 3. Move `status.ts` with the `after` fix and its test.
