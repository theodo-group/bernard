# How a run session is kept alive

Accepted · 2026-12-01

## Context

ADR-0047 starts the orchestrator in a `tmux` session of the feature's working copy, on both runners. Each runner also has a `supervisor`, `none` by default, that says what keeps its steps alive (ADR-0057). The run session ignored it: a project left on the defaults still needed `tmux` as soon as a run left the terminal. On Windows, which has no `tmux`, every launch from the viewer failed, and `bernard run` worked only with `--foreground`, which the viewer cannot pass. The run session was also driven through `bash`, on every OS.

## Criteria

1. **Works by default on every OS**: a project on the defaults runs from the CLI and the viewer, on Windows too, with no flag.
2. **Survives the terminal**: the run outlives the `bernard` that started it, and `bernard attach` follows it from another terminal (ADR-0047).
3. **One setting**: one choice says what keeps a project's processes alive, its steps and its run.
4. **Simple**.

## Options

- **A `tmux` session on every runner (today).** Survives the terminal (2), but fails on a machine without `tmux` (1), ignores the runner's `supervisor` (3).
- **A flag of `bernard view`, `--foreground`.** The viewer drives each run in a process of its own when asked. Fails 1 (the default still fails, with an error naming the flag), and adds a second setting beside the supervisor (3).
- **The run kept by the runner's supervisor, through the runner's host.** The `RunHost` port gains `startRun` and `attach`. The local runner keeps the run as its `supervisor` says: `none`, a detached Node process; `tmux`, today's session. The Coder runner keeps `tmux` in the workspace, whose Linux image ships it, and where an SSH session that ends must not end the run. Meets 1 and 3, keeps 2 with the progress log and two files beside it. A second implementation to maintain costs on 4.
- **A platform table, checked before a launch.** Refuses the combinations an OS cannot run. Meets 1 only through a third value, `supervisor: 'auto'`, implicit, since `.factory/` is shared across machines (3, 4).

## Comparison

| Option | 1. Every OS | 2. Survives | 3. One setting | 4. Simple |
| --- | --- | --- | --- | --- |
| `tmux` everywhere | 🔴 | 🟢 | 🔴 | 🟢 |
| `bernard view --foreground` | 🔴 | 🟢 | 🔴 | 🟢 |
| The runner's supervisor, through its host | 🟢 | 🟢 | 🟢 | 🟠 |
| A platform table | 🟠 | 🟢 | 🟠 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The run kept by the runner's supervisor, through the runner's host. It alone works by default everywhere, with the one setting projects already have. This amends ADR-0047: a port abstracts how the host keeps the run, and the run session is a `tmux` session only where the supervisor or the runner says so.

- `RunHost` carries `startRun` and `attach`; `startRunSession` and `attach` of `run-session.ts` call them. The CLI and the viewer go through them alike.
- The local runner with `supervisor: 'none'` starts `bernard <run|resume> … --foreground --checked` through a wrapper run by `node -e`, detached, its output in the feature's progress log. The wrapper writes the run's pid and, once it ends, its exit code beside the log, as the `tmux` session does: the `bernard` that started it may be gone. No `bash`, no `tmux`.
- With `supervisor: 'tmux'`, and on Coder, the run session stays the `tmux` session `run-<feature>`.
- A second start is refused while the feature's lock is held, or while the run's pid lives with no exit code written.

## Consequences

- A project on the defaults runs on Windows, from the CLI and the viewer.
- A local run kept by no supervisor runs its steps attached to it, as before: a killed run process loses its running step, which `bernard resume` runs again.
- The lock's liveness check still asks `ps` for a process's start time, which a Windows machine without it cannot answer: the next gap on the way to Windows.
- Amended later: on Coder, each call the run host makes to the workspace gives up after 60 s, except the follow of `attach`, which lasts as long as the run. A call that does not answer refuses the launch, naming the workspace and `coder restart <workspace> --yes`.
- Amended later: on a loaded machine, the exit code may come well after the run ends. A second start is also refused while the wrapper lives with no exit code written, and the run is reported ended, with code 1, only once both are dead without one. A pid counts only for a process that started before its file was written.
