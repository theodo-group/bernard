# What a delivered workspace leaves behind

Accepted · 2026-11-04

## Context

The Coder runner gives each ticket a workspace, and each feature one for its upstream steps (ADR-0021). A `DONE` ticket's workspace was stopped, which kept its home volume and its network, and a feature's workspace was never stopped: on a developer's machine, every delivered feature left a running container and a volume per ticket behind. A workspace stays up while its owner is in flight so that a resumed run picks its steps up (ADR-0020); once the owner is delivered, nothing runs there again.

## Criteria

1. **Nothing left behind**: a delivered feature holds no container, volume or network.
2. **Resume stays cheap**: a resumed run does not rebuild a workspace that still has work to do.
3. **No work lost**: what a workspace holds is on the remote before it goes.

## Options

- **Stop a done ticket's workspace, keep the feature's.** The current way. Its volume, its network and the feature's running containers stay (1). A stopped workspace restarts in about ten seconds, but nothing restarts a delivered one (2).
- **Delete a done ticket's workspace, and the feature's once the feature is delivered.** Nothing stays once the run ends (1). Only delivered owners go: a ticket in flight keeps its workspace, and a resumed run finds a done ticket's record on its remote branch, or on the feature's once it landed (2). A ticket's commits and record are pushed before it is `DONE`, and the feature's records are pushed as they are written (3).
- **Delete the feature's workspace once its upstream steps end.** Frees it sooner, but the feature's workspace still runs git for the delivery: landing a ticket that merges itself reads the feature's branch there, and so does a resumed run (2).

## Comparison

| Option | 1. Nothing left behind | 2. Resume stays cheap | 3. No work lost |
| --- | --- | --- | --- |
| Stop tickets, keep the feature's | 🔴 | 🟢 | 🟢 |
| Delete each once delivered | 🟢 | 🟢 | 🟢 |
| Delete the feature's after upstream | 🟢 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Delete each workspace once its owner is delivered: it is the only option that leaves nothing behind without rebuilding a workspace mid-run.

- A ticket's working copy goes once the ticket is `DONE`, after it landed when it ends on `merge`.
- The feature's goes once the feature is delivered and nothing in it is still needed, such as a trace not yet archived.
- The local runner removes worktrees in the same way, and a release loses no uncommitted work.

## Consequences

- A delivered feature leaves no running workspace behind, but for one that still holds what nothing else does.
- A step that has to run again in a delivered ticket, which nothing does today, pays a full workspace build.
- Ending undone deletes no workspace: a resumed run finds them.
