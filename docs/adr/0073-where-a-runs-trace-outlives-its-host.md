# Where a run's trace outlives its host

Accepted · 2026-12-03

## Context

On Coder, the orchestrator runs in its feature's `<feature>-plan` workspace (ADR-0047), which also holds the run's folder: its trace, machines, snapshots and session logs. Once the feature is delivered, `releaseFeature` deletes that workspace (ADR-0024), so the orchestrator deletes the box it runs in before it writes `run.end`. Every feature delivered on Coder is listed _interrompu_ instead of _livré_, and its trace is lost apart from what `bernard view` last copied.

ADR-0024 dates from when the orchestrator ran on the laptop, and ADR-0047 never revisited it. The `Runner` (the working copies) and the `RunHost` (where the orchestrator lives) name the same workspace without knowing about each other. Records left the volume a run may delete with ADR-0063, but the trace did not.

## Criteria

1. **The trace survives its workspace**: a delivered run keeps its trace and ends `done`, whatever deletes its workspace.
2. **Nothing lingers**: a delivered feature still holds no container, volume or network (ADR-0024).
3. **The orchestrator works on its own**: it cleans up without the viewer, which stays optional.
4. **Simple**: few moving parts, and no reversal of ADR-0047 beyond the need.

## Options

- **A dedicated, long-lived run-host workspace per project.** `-plan` and ticket workspaces become working copies only, and the trace sits on a volume no run deletes. Meets 1 and 3 and separates `Runner` from `RunHost` at the root. But it keeps one always-on workspace per project, with a checkout of the project and `.factory/` (ADR-0054), and reverses part of ADR-0047: the feature lock, the run sessions, `attach`, `status` and the viewer's launches move (4). Nothing lingers per feature, but one workspace always does (2 🟠).
- **Persist the trace, then release the workspace last.** The run archives its trace on a branch, then deletes its own workspace once its process has exited. Keeps ADR-0047's one workspace per feature (4, 2), and the trace survives like the records do (1, ADR-0063). It adds an adapter behind the telemetry port that the viewer reads, and the delete must wait for the process to exit (4 🟠). The orchestrator does it all (3).
- **The viewer deletes the delivered workspace once it copied `run.end` (the first draft of this decision).** Meets 1 once the copy is done. It moves the workspaces' lifecycle to a read-only follower, and without `bernard view` running nothing is cleaned up (3 🔴, 2 🔴).

A store other than a branch (another repo, a database, an object store) and archiving session logs are out of scope.

## Comparison

| Option | 1. Trace survives | 2. Nothing lingers | 3. On its own | 4. Simple |
| --- | --- | --- | --- | --- |
| A run-host workspace per project | 🟢 | 🟠 | 🟢 | 🔴 |
| Persist, then release last | 🟢 | 🟢 | 🟢 | 🟠 |
| The viewer deletes it | 🟠 | 🔴 | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A run's trace outlives its host on a branch: persist, then release last. It alone keeps one workspace per feature and leaves nothing behind, without the viewer. This amends ADR-0031, ADR-0024 and ADR-0047.

- `adapters.telemetry` takes `{ type: 'branch', branch: 'bernard/runs' }` next to `{ type: 'jsonl' }`; `dir` is optional, as for `jsonl`. Live writes still go to the run's folder, which `bernard view` copies while the run goes on.
- The telemetry port's `RunWriter` gets `archive()`, called once the run has written its end. The JSON-lines adapter archives nothing. The branch adapter wraps it: at each `run.end` (`done`, `stalled`, `failed` or `interrupted`) it commits `run.json`, `events.jsonl`, `machines.json` and `snapshots/` under `<run>/` on the branch, in a clone of its own under the scratch folder, and pushes, retrying when the branch moved.
- Session and attempt logs are never archived: they can quote anything a session read. The archived lines are redacted with the run's secrets, and a leak found in the staged files refuses the commit, as for the records (ADR-0042, ADR-0063). An archive that fails is said and traced as a warning, and the run keeps its workspace.
- The order at the end of a run is: write `run.end`, archive, release. `drive.ts` traces `run.end` before it releases the feature's workspace.
- On Coder, `releaseFeature` deletes the feature's workspace from inside it, only after the run's archive is pushed and only once the orchestrator's process has exited: a detached process in the workspace waits for the orchestrator's pid, then runs `coder delete <feature>-plan --yes`. The runner knows it is hosted from `CODER_WORKSPACE_NAME`, which Coder sets in every session of a workspace.
- With the JSON-lines adapter only, a run hosted in its feature's workspace keeps the workspace and says how to delete it (`coder delete <feature>-plan --yes`). A run outside the workspace (`--foreground` on a laptop) deletes it at once, as before.
- The branch is neither the records' branch nor a code branch (the checks of the records' branch apply). Each feature archives from a clone of its own, `<scratch>/runs-archive/<feature>`; a commit reads `run <run>: <feature> <status>`. A run that fails while it prepares is archived too, an archive has a 2 min ceiling, and a signal's a 30 s one.
- The detached process waits for the orchestrator's pid, then 3 s for the run session's exit file, then deletes. A failed delete shows only in `<scratch>/release-<name>.log`.
- The orchestrator manages every workspace. `bernard view` reads the branch and deletes nothing: every 30 s it fetches it in a clone of its own, `<scratch>/runs-archive/view`, and a run whose local copy has no `run.end` takes the archived files, and lists `done`, `stalled`, `failed` or `interrupted` from its own end.

## Consequences

- A delivered run ends `done` and is listed _livré_, and its trace stays on `bernard/runs`.
- A delivered feature on Coder leaves its branches and pull requests, and one more folder on `bernard/runs`, as ADR-0024 intended.
- The telemetry port now has two adapters, and a store other than a branch comes as one more.
- A run that archives nothing, or whose archive fails, leaves its workspace for the developer to delete by hand.
- Runs delivered before this change keep their workspaces: `coder delete <feature>-plan --yes`.
- A second hosting of the orchestrator, such as a run-host workspace, stays open: the `Runner` and the `RunHost` still name the same workspace.
