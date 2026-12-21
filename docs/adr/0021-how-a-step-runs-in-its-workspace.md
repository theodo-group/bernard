# How a step runs in its workspace

Superseded by ADR-0057 · 2026-10-22

## Context

The Coder runner waits on each step through one `coder ssh` session, and reads the step's outcome from that session's stdout. A network cut, a sleeping laptop or a restart of the orchestrator's machine ends the session: the step counts as a crash and runs again, and the session's work is lost.

## Criteria

1. **Survives the caller**: a network cut or an orchestrator restart doesn't kill the step, and its result can be read later.
2. **Fits the ticket workspace**: one long-lived workspace per ticket, reused by its steps, with its database and branch.
3. **Simplicity**: few moving parts, little to install, easy to debug.

## Options

- **`nohup`.** As simple (3), but nobody can watch a running step live.
- **`tmux` session per step.** The runner starts the driver in a `tmux` session of the ticket's workspace and follows it by polling: a dropped connection only delays a poll, and a resumed run picks the step up (1, 2). A human can `tmux attach` to watch it, and the workspace image ships `tmux` (3).
- **`systemd-run`.** Workspace images often run without systemd (3).
- **Coder Tasks.** Ties the runner to a Coder version and its task model, which maps poorly onto the driver's stream (3).
- **AFK.** Each run is a fresh clone, with no workspace or database kept between a ticket's steps (2). It replaces Coder rather than detaching inside it; it belongs in its own runner adapter.

## Comparison

| Option | 1. Survives the caller | 2. Fits the ticket workspace | 3. Simplicity |
| --- | --- | --- | --- |
| `nohup`, a stream file and a pid file | 🟢 | 🟢 | 🟢 |
| `tmux` session per step | 🟢 | 🟢 | 🟠 |
| `systemd-run --user` transient unit | 🟢 | 🟢 | 🔴 |
| Coder Tasks / AgentAPI | 🟢 | 🟢 | 🔴 |
| AFK runs | 🟢 | 🔴 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A `tmux` session per step. A step runs detached, in a `tmux` session of its ticket's workspace, and the runner follows it by polling.

- The runner starts the driver in a `tmux` session named after the step and its attempt, writing its stream to a file in the workspace's scratch directory, and returns.
- It polls the workspace with short `coder ssh` calls: it copies the stream's new lines into the local session log, and checks whether the `tmux` session still runs. A dropped connection only delays a poll.
- Once the session ends, the outcome is read from the stream file, as it was from stdout. A session that ended without a valid outcome is a crash.
- On `bernard resume` (ADR-0020), the runner looks for the step's `tmux` session and stream file first: a step still running is followed again, a step that finished is read. Only a step the runner cannot find runs again as a crash. This amends ADR-0020.
- A human can `tmux attach` to a running step to watch it.

AFK is rejected for this runner only.

## Consequences

- The workspace image ships `tmux`.
- The orchestrator's machine can sleep or restart while steps run; a resumed run picks them up.
- A step's stream lives in the workspace until the runner has copied it.
