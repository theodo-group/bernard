# 02 - orchestrator uses `Owner`

Depends on: 01-contracts-owner
Graph: ticket

## Goal

The orchestrator writes and parses the record's name, the actor's id, the working copy's key and the attempt key through `Owner`.

## Scope

- `packages/orchestrator/src/record/layout.ts`, `record/replay.ts`, `record/record.ts`, `feature.ts`, `status.ts`, `replayed-events.ts`, `live-sessions.ts`, `step/implementations.ts`, `feature-command.ts`, and any other file of the package `git grep` finds with `ticket ?? 'feature'`, `ticket-${`, `'ticket-'`, `FEATURE_ACTOR_ID`, `TICKET_ACTOR_PREFIX`, `ticketActorId`.
- `packages/testing/src/doubles.ts` (its `ticket ?? 'feature'` follows).
- `RecordOwner` stays the plain pair (or re-uses a contracts pair type); `Owner` satisfies it, ports keep their signatures.
- `FEATURE_ACTOR_ID`, `TICKET_ACTOR_PREFIX`, `ticketActorId` and `FEATURE` become private to `Owner` or are deleted once no caller is left in any package that depends on them; if the other tickets still use one, it stays until ticket 04.

## Acceptance criteria

- Record paths for a feature and a ticket are the same as before (existing record-layout tests pass unmodified).
- Actor ids in emitted events and traces are the same (existing status, replayed-events and feature tests pass unmodified).
- Replaying a past record and the past-trace fixtures in `packages/testing/src/past-traces.ts` still reads (ADR-0075); the fixtures are not edited.
- `git grep` in `packages/orchestrator/src` and `packages/testing/src` finds no hand-written `ticket-${`, `'ticket-'`, `ticket ?? 'feature'` outside tests of past formats.
- Typecheck, lint, unit and integration tests of the orchestrator and testing packages pass.

## Leaves out

CLI, telemetry and viewer callers; changes to what is stored or shown.
