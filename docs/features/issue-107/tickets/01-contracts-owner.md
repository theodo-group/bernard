# 01 - `Owner` in contracts

Depends on: none
Graph: ticket

## Goal

Add the `Owner` class to `packages/contracts`, with its tests, so the other tickets can move their callers onto it.

## Scope

- `packages/contracts/src/owner.ts`: `Owner`, built from the plain pair (`new Owner(feature, ticket?)`, `Owner.of({ feature, ticket })`). Members: `name` (ticket id, or `feature`), `label` (`the feature` / `ticket <id>`), `actorId` (`feature` / `ticket-<id>`), `Owner.ofActor(actorId, feature)` (reads an actor id back), `workingCopyKey` (today's `${feature}/${ticket ?? ''}`), and one attempt-key method per distinct persisted format (the implementer lists today's formats at the five sites first: `<name> <step> #<n>` in the orchestrator replay, `<ticket>/<step>/<n>` in the CLI trace; in-memory-only keys take the replay format).
- `packages/contracts/src/owner.test.ts`.
- Export from the package as `ids` is, whatever its `package.json` exports require.
- `CONTEXT.md`: a one-line `Owner` entry (work units section) saying it names a feature or one of its tickets.
- One JSDoc on the class; no other comment.

## Acceptance criteria

- `Owner` of a feature alone gives `name` `feature`, `label` `the feature`, `actorId` `feature`; with ticket `01` gives `01`, `ticket 01`, `ticket-01` (unit test).
- `Owner.ofActor(owner.actorId, feature)` equals the owner it was built from, for a feature and for a ticket (unit test: the round trip).
- `Owner.ofActor` reads the past actor ids `feature` and `ticket-<id>`, and returns no ticket for an id that is not a ticket's actor (unit test).
- `workingCopyKey` and each attempt key equal the strings the code writes today, for a feature and a ticket (unit test).
- `Owner` holds no zod schema and no stored shape changes: contracts' existing tests pass unmodified.
- Typecheck, lint and the tests of `packages/contracts` pass; `CONTEXT.md` states `Owner` once.

## Leaves out

Moving any caller (tickets 02-04); the IDR (ticket 04); any ADR.
