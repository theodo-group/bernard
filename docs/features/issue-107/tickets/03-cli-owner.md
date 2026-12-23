# 03 - CLI uses `Owner`

Depends on: 01-contracts-owner
Graph: ticket

## Goal

The CLI builds the record's name, the human label, the working copy's key and the attempt key through `Owner`.

## Scope

- `packages/cli/src/records/remote-records.ts`, `runners/tracked.ts`, `runners/live-attempts.ts`, `runners/missing-supervisor.ts`, `block.ts`, `inbox.ts`, `progress.ts`, `pulse.ts`, `session.ts`, `run/trace.ts`, and any other CLI file `git grep` finds with `ticket ?? 'feature'`, `` `ticket ${ ``, `the feature`, `ticket-${`.
- The MongoDB adapters keep `ticket ?? null`: the stored column is the plain ticket.
- A message that prints bare `feature` where `label` says `the feature` keeps its text: the caller keeps its own wording, and its choice is noted in the pull request.

## Acceptance criteria

- Every message of `block`, `inbox`, `progress`, `pulse`, `session` and `missing-supervisor` is the same string as before for a feature and for a ticket (existing tests pass unmodified).
- The CLI trace's attempt key and the remote records' names are the same as before (existing tests pass unmodified).
- Requests, records and snapshots still hold the plain `feature` and `ticket` (the MongoDB and git adapter contract tests pass unmodified).
- `git grep` in `packages/cli/src` finds no hand-written `ticket ?? 'feature'`, `` `ticket ${ ``, `ticket-${` outside tests of past formats.
- Typecheck, lint, unit and integration tests of the CLI pass.

## Leaves out

Orchestrator, telemetry and viewer callers; any change to a message's wording.
