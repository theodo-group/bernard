# 03 - The `queued` state in the orchestrator, the trace and `bernard status`

Graph: `ticket`
Depends on: 01-workspace-slots

## Goal

A ticket waiting for a slot shows as queued, apart from running and waiting on a human.

## Scope

- `packages/orchestrator/src/status/standing.ts`: `{ state: 'queued'; step; place? }` in `ActorView`; `standing()` leaves it alone.
- `packages/orchestrator/src/status/status.ts`: emitted when the runner reports an actor in the queue.
- `packages/contracts/src/record/trace.ts`: optional `queued` state.
- `packages/cli/src/status.ts` (`bernard status` output); the tracker status mapping gains nothing.

## Acceptance criteria

- `status.test.ts`: an actor whose runner reports queue place 2 is `queued` with `place: 2`; once it starts it is `running`.
- `standing.test.ts`: `queued` does not change the standing computed.
- A trace written before this ticket, with no `queued`, still parses and reads (ADR-0075).
- `bernard status` prints a queued ticket apart from running and waiting ones.
- Existing behaviour kept: `running` and `waiting` render as before; the tracker mapping is unchanged.

## Leaves out

The viewer, docs.
