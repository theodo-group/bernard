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

- The telemetry port gets an archive step, taken once the run has written its end, and a second adapter that keeps the runs' files and archives them on a branch of their own.
- The session logs are never archived: they can quote anything a session read. What is archived is redacted and scanned, as the records are (ADR-0042, ADR-0063).
- An archive that fails is a warning, and a run hosted in its feature's workspace keeps it.
- The order at the end of a run is: write its end, archive, release.
- A run hosted in its feature's workspace deletes it only once its trace is archived and its own process has exited.
- The orchestrator manages every workspace. `bernard view` reads the branch and deletes nothing.

## Consequences

- A delivered run ends done, and its trace stays on the branch.
- A delivered feature on Coder leaves its branches and pull requests, and its archived run, as ADR-0024 intended.
- A store other than a branch comes as one more adapter.
- A run hosted in its workspace that archives nothing, or whose archive fails, leaves it for the developer to delete by hand.
- A second hosting of the orchestrator, such as a run-host workspace, stays open: the `Runner` and the `RunHost` still name the same workspace.
