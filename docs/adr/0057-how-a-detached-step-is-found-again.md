# How a detached step is found again

Accepted · 2026-11-19

## Context

ADR-0021 runs each step of the Coder runner in a `tmux` session that the runner polls, so that a resumed run picks the step up instead of rerunning it as a crash. It leaves open whether the local runner does the same, whether command steps (ADR-0052) do, where a step's stream and outcome live, and how its write scope (ADR-0014) is checked once the run that started it is gone. Its first implementation ran every step of both runners in `tmux`, and refused a machine or a workspace without it: every project, and every developer's machine, then had to install `tmux`, which Windows does not have.

## Criteria

1. **No forced dependency**: a project runs with nothing more to install, on any machine the factory runs on.
2. **Survives the run, where wanted**: a project that asks for it gets a step that outlives a stopped run, a sleeping laptop or a dropped connection, and a resumed run picks it up.
3. **Found from the working copy alone**: a resumed run, on any machine, finds the step without anything the stopped run kept in memory.
4. **Explicit**: what keeps a step running is what the config says, never a guess from the machine.
5. **Simplicity**: one way to follow a step, whatever keeps it running.

## Options

- **One mechanism, `tmux` required on both runners.** Every step runs in a `tmux` session; a working copy without `tmux` stops the run. Survives the run everywhere (2, 3, 4, 5), but forces `tmux` on every project and every machine, and on Windows it has none (1).
- **`tmux` by default, attached where it is missing.** Survives the run where `tmux` is (2, 3), installs nothing (1), but the same config behaves one way on one machine and another way on the next, without saying so (4).
- **A supervisor port, `none` by default, `tmux` on demand.** The config names what runs each step: `none`, attached to the run, or `tmux`, detached. Both write the same step folder, which the runner follows the same way (3, 5). Nothing to install by default (1), the survival a project asks for (2), and a missing `tmux` is said, never guessed (4).
- **A state file on the orchestrator's machine.** Records which process runs which step: lost with the machine, and absent on another one (3).

## Comparison

| Option | 1. No forced dependency | 2. Survives the run | 3. Found from the working copy | 4. Explicit | 5. Simplicity |
| --- | --- | --- | --- | --- | --- |
| One mechanism, `tmux` required | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| `tmux` by default, attached where missing | 🟢 | 🟢 | 🟢 | 🔴 | 🟠 |
| A supervisor port, `none` by default | 🟢 | 🟠 | 🟢 | 🟢 | 🟠 |
| A state file on the orchestrator's machine | 🟢 | 🟠 | 🔴 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A supervisor port, `none` by default, `tmux` on demand. This amends ADR-0021, whose `tmux` session per step becomes the `tmux` supervisor.

- A supervisor starts a step, tells whether it runs, and stops it. The project's config picks it, on both runners, and a developer can pick it for their own machine.
- `none` runs the step attached to the run. `tmux` runs it detached, in a session a human can attach to.
- Every step leaves what a resumed run needs in its working copy, whatever ran it, and the runner follows it the same way under both.
- A resumed run reads a step that ended, follows one still running detached, and runs any other again as a crash.
- A missing `tmux` is said, never guessed. On the developer's machine, a step that can be neither followed nor stopped runs again only on their word.

## Consequences

- No project needs `tmux` for its steps. One that sets it gets steps that survive a stopped run, a sleeping laptop or a dropped connection.
- Under `none`, a stopped run runs its unfinished steps again as crashes.
- Another supervisor, such as `systemd-run`, `nohup` or one for Windows, is one more adapter of the port.
- A run killed while a `tmux` step runs leaves the step running in its working copy until it ends, or until the next step starts there.
- CI installs `tmux`, so that the tests run both supervisors.
