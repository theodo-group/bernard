# Stop the workspaces of a run that ends undone

Graph: `ticket`
Depends on: none

## Goal

A run that ends `stalled`, `failed` or interrupted (SIGINT, SIGTERM) on Coder stops every workspace it holds, its feature's `<feature>-plan` included, once `run.end` is written, the records are pushed and the trace is archived. A stopped workspace keeps its disk and branch; `bernard resume` and a viewer answer start it again. ADR-0081 and `plan.md` give the approach.

## Scope

- `packages/cli/src/runners/runner.ts`, `runners/git/git.ts`, `runners/tracked.ts`: the `parkFeature(feature, { archived })` port next to `park` and `releaseFeature`; the git runner wraps it in a turn like `releaseFeature`.
- `packages/cli/src/adapters/coder/runner.ts`, `host-release.ts`: outside the workspace, `coder stop` at once with `park`'s retries; inside it, a `stop` mode of `keepHost` whose waiter waits for the pid, sleeps the grace (3 s plus the viewer's 2 s copy interval), exits if the feature's lock (`<scratch>/locks/<feature>.lock`) holds a live pid, else runs `coder stop <feature>-plan --yes`. A `parked` flag makes it one waiter per run. Running ticket workspaces still held are stopped too. A failed archive or the `jsonl` telemetry stops, never deletes.
- `packages/cli/src/**/drive.ts`, `session.ts`: after `run.end` and the archive, call `parkFeature` when the status is not `done`; the same in the failure path and in `trapSignals` (after the archive, before `close`). `done` keeps `releaseFeature`.
- The local runner: `parkFeature` is a no-op.
- `packages/cli/src/adapters/coder/run/mirror.ts` and the viewer's answer path: a stopped workspace's last copy is neither deleted nor marked interrupted; the answer starts a stopped workspace (`purpose: 'start'`, not `'follow'`).
- `packages/cli/test/helpers/fake-coder.ts` (`stop`, `start`, a `stopped` record, a non-always-`running` status in `list`) and tests next to `packages/cli/test/coder/release-host.int.test.ts`.
- Every file `git grep` finds naming what changes (`park`, `releaseFeature`, `keepHost`) is updated in the same ticket.

## Acceptance criteria

1. A Coder run ending `stalled` or `failed` calls `coder stop` on `<feature>-plan` and leaves no workspace running; the order is `run.end` < archive < stop (integration test with the fake coder).
2. `trapSignals`/session runs the park callback after the archive on SIGINT and SIGTERM; an end-to-end signal test with the fake coder ends with the workspace stopped.
3. With a failed archive, and with the `jsonl` telemetry only, `stopped` holds the workspace and `deleted` is empty.
4. When the lock holds a live pid as the waiter wakes, no stop is issued.
5. A stalled run that then throws, or a signal after a stall, spawns one waiter.
6. With the fake `list` showing the workspace stopped, `bernard resume` builds it again with `start`; the viewer's answer path starts a stopped workspace.
7. A mirror test: a stopped workspace's last copy holds `run.end`, is kept, and is listed stalled with the steps it waits on.
8. A run ending `done` behaves as before: the existing release tests stay green, `parkFeature` is not called.
9. On the local runner, `parkFeature` does nothing.
10. `pnpm` checks of `CONTRIBUTING.md` (lint, types, knip, tests) pass.

## Leaves out

- Docs, IDR and the demo (ticket 02).
- A run that fails before its runner is built; `kill -9`, power cuts.
- Deleting any workspace.
