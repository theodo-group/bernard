# Stop a feature's workspace when its run ends without being done

ADR: [0081](../../adr/0081-what-a-run-that-ends-undone-leaves-running.md) (Proposed). It amends how ADR-0024 keeps workspaces of an undone run: kept, and stopped.

## Approach

Reuse the detached waiter of `packages/cli/src/adapters/coder/host-release.ts`, which today waits for the orchestrator's pid, then runs `coder delete`. It also runs `coder stop <feature>-plan --yes`, after a guard.

1. **Runner port** (`runners/runner.ts`, `runners/git/git.ts`, `runners/tracked.ts`): a new `parkFeature(feature, { archived })` next to `park` and `releaseFeature`: "frees what the feature's own working copy holds while the run waits on a human or is over undone: its disk and branch stay". The git runner wraps it in a turn like `releaseFeature`.
2. **Coder runner** (`adapters/coder/runner.ts`, `host-release.ts`):
   - Outside the workspace (`!runsIn`): `coder stop` at once, when running, with the retries `park` uses.
   - Inside it: `keepHost` gains a mode. In `stop` mode the waiter script is `wait for pid; sleep grace; if the feature's lock holder is alive, exit; exec coder stop "$2" --yes`. The lock is `<scratch>/locks/<feature>.lock` (`lock.ts`, `{pid,since}`); the shell reads its pid and tests `kill -0`. A dead or missing holder lets the stop go; a new run that took the feature keeps its workspace. The residual race between the check and the stop is accepted and noted in the IDR.
   - A failed archive or the `jsonl` telemetry still stops (never deletes): the trace stays on the disk. The warning says so, instead of `coder delete`.
   - The grace before a stop is the 3 s of the delete plus the viewer's copy interval (2 s), so that the viewer's last copy holds `run.end` (point 5, see 4).
   - The detached process is idempotent per run: the runner keeps a `parked` flag, so a stalled run that then throws, or a signal after a stall, spawns one waiter.
3. **End of a run** (`drive.ts`, `session.ts`): after `run.end` and `session.archive()`, `drive` calls `runner.parkFeature` when the status is not `done` (`releaseFeature` stays for `done`, unchanged: point 6). `session.ts` does the same after `archive?.()` in the failure path and in `trapSignals` (a `park` callback run after the archive and before `close`, within the signal's ceiling; SIGINT and SIGTERM). A run that fails before its runner exists stops nothing: a documented limit.
4. **Viewer** (`adapters/coder/run/mirror.ts`, viewer code): the mirror still copies running workspaces only, so a stopped workspace keeps the last local copy; the waiter's grace makes that copy hold `run.end` and what the run waits on. With the `branch` telemetry the archive holds it too (ADR-0073), and the viewer already reads it. The viewer keeps listing the stalled run from the local copy. Check in tests that a copy of a stopped workspace is neither deleted nor marked interrupted.
5. **Resume and answer**: `coderRunHost` already `ensureWorkspace`s with `purpose: 'start'`, which starts a stopped workspace (`workspace.ts`). The viewer's answer goes through the same start path; verify it, and add the start when the answer path uses `purpose: 'follow'` (which refuses a non-running workspace). The record is replayed from the remote, so the run goes on from it.
6. **Local runner**: `parkFeature` is a no-op.
7. **Remaining tickets' workspaces**: `park` already stops waiting tickets; a run that ends undone also stops every ticket workspace it still holds that is running (the runner lists its workspaces), so that nothing of the feature runs.

## Decisions

- Stop, never delete, for every non-`done` end (ADR-0081).
- Reuse the waiter over a new mechanism; the lock check is done in the waiter's shell, with no `bernard` call, since the process outlives the orchestrator.
- The viewer is made right by a grace delay, not by a new channel: simple, and the archive covers the case the viewer is absent.
- A feature failing before its runner is built is out of scope.
- Docs: `docs/overlay/coder.md` ("When a workspace is created, stopped and deleted") and `docs/overlay/runner.md` ("Where a run goes on", the answer's wait); the IDR `docs/idr/steps-and-endings.md` with the `idr` skill, citing ADR-0081; `CONTEXT.md` if a term is needed.

## Acceptance criteria and checks

1. Stalled/failed leaves nothing running, after push and archive: integration test next to `test/coder/release-host.int.test.ts`; the fake `coder` in `test/helpers/fake-coder.ts` gains `stop` (records in a `stopped` file, marks the workspace stopped in `list`, whose status is no longer always `running`) and `start`. Tests: the stop waits for the waiter (spawn captured, then run for real), ordering `run.end` < archive < stop.
2. SIGINT/SIGTERM: a test of `trapSignals`/session that the park callback runs after archive; an end-to-end signal check with the fake coder.
3. Failed archive and `jsonl` only: stop is called, `delete` is not (assert on `deleted` and `stopped`).
4. Resume and viewer answer start the stopped workspace: test with the fake `list` showing it stopped, then `ensureWorkspace` building it again; a test of the answer path.
5. Viewer: mirror test that a stopped workspace's last copy holds `run.end` and is listed stalled with its waiting steps.
6. `done` unchanged: existing release tests stay green.
7. Local runner: a test that `parkFeature` does nothing.
8. Guard: a test where the lock holds a live pid when the waiter wakes: no stop.
9. Demo: `pnpm demo:replay --gates` shows the stall's `<feature>-plan` stopped, then started by the resume; list it in `demo/README.md` under _What it shows_.
