# 04 - telemetry and viewer use `Owner`, IDR follows

Depends on: 01-contracts-owner
Graph: ticket

## Goal

Telemetry and the viewer build and parse the actor's id and the attempt key through `Owner`, and the last hand-written copies of the rule are gone.

## Scope

- Telemetry: `span-attributes.ts`, `runs/actors.ts`, `runs/features.ts`, `runs/step-baselines.ts`, `spans/spans.ts`, and any telemetry file `git grep` finds with `ticket-${`, `'ticket-'`, `startsWith('ticket-')`, `ticket ?? 'feature'`.
- Viewer: `run/derive.ts`, `routes/features.$feature.*`, and the `components/*` that build or parse `ticket-<id>` or print `ticket ?? 'feature'`, importing `Owner` from `@bernard/contracts` as the pages import `ids` today.
- Cleanup: delete `FEATURE_ACTOR_ID`, `TICKET_ACTOR_PREFIX`, `ticketActorId` and `FEATURE` if no caller is left in any package.
- The IDR of records and traces (`docs/idr/`), if it states the actor id rule: point it at `Owner`.

## Acceptance criteria

- Actor ids in span attributes and in the runs read from past traces are the same (existing telemetry tests and the past-trace fixtures of `packages/testing/src/past-traces.ts` pass unmodified, ADR-0075).
- The viewer lists the same actors, features and steps for a feature and a ticket (existing derive and component tests pass unmodified).
- An actor id that is no ticket's (neither `feature` nor `ticket-<id>`) is read as it was before (a test per site that parsed one).
- `git grep` over `packages/` finds no hand-written `ticket-${`, `'ticket-'`, `startsWith('ticket-')`, `ticket ?? 'feature'`, `` `ticket ${ `` outside `owner.ts` and tests of past formats.
- Typecheck, lint, unit tests of telemetry and the viewer pass; `pnpm demo:replay` shows the same records, traces and messages.

## Leaves out

Orchestrator and CLI callers; a new demo script (this is an internal refactor, `pnpm demo:replay` is the check); any change to a visible page.
