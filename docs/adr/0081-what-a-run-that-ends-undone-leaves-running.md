# What a run that ends undone leaves running

Proposed · 2026-12-23

## Context

A run that ends `stalled`, `failed` or `interrupted` is not delivered, so ADR-0024 keeps every workspace it holds: a resumed run picks its steps up there. The workspaces of waiting tickets are stopped while they wait, but the feature's own workspace, which hosts the orchestrator (ADR-0047), keeps running for days, until someone resumes the feature or deletes it. It holds memory for nothing, and a workspace nobody works in would hold a slot of the cap on running workspaces.

## Criteria

1. **Nothing idle runs**: a run that ended holds no running workspace.
2. **No work lost**: the records, the trace and the branch stay readable and resumable (ADR-0020, ADR-0073).
3. **Answering stays quick**: a human's answer to a gate does not wait long.
4. **Simple**: few moving parts, and one way to end a workspace from inside it.

## Options

- **Keep the feature's workspace running.** The current way. It answers at once (3) and is simple (4), but holds memory for days (1).
- **Stop it once the run has ended, archived and exited.** The disk and branch stay, so nothing is lost (2), and the same detached wait that deletes a delivered feature's workspace does it (4). A resume or an answer starts the workspace again, at the price of a restart of tens of seconds (3 🟠).
- **Delete it, and rebuild it from the remote on resume.** Frees the disk too (1). The trace is on its disk when nothing archives it, so it can be lost (2 🔴), and a rebuild costs more than a restart (3 🔴).

## Comparison

| Option | 1. Nothing idle runs | 2. No work lost | 3. Quick answer | 4. Simple |
| --- | --- | --- | --- | --- |
| Keep it running | 🔴 | 🟢 | 🟢 | 🟢 |
| Stop it once ended | 🟢 | 🟢 | 🟠 | 🟢 |
| Delete it | 🟢 | 🔴 | 🔴 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Stop the workspace, never delete it: it is the only option that frees memory and loses nothing. The order at the end of a run is: write `run.end`, archive, exit, stop (ADR-0073). A signal does the same; a hard kill and a power cut are out of scope. A stop never takes a workspace a new run holds in the meantime. A stopped workspace is started again by `bernard resume` and by an answer given in the viewer, and the run goes on from its records.

## Consequences

- A run that ended undone holds only disks and branches. ADR-0024's "keeps every workspace" now means kept, and stopped.
- Answering a gate waits for the workspace to start again: 22, 46 and 114 s were measured for three restarts on one local Coder.
- The viewer copies runs from running workspaces only, so the run's end must be in its last copy or in its archive before the workspace stops.
- The local runner has nothing to stop and does not change.
