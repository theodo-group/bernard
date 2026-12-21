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

- A supervisor starts a step, tells whether it runs, and stops it. `adapters.runner.supervisor` picks it, on both runners: `none`, the default, or `tmux`. A developer sets it for their machine in `.factory/factory.local.ts`.
- `none`: the step is a child of `bernard run`, which holds its shell open; the pid file in the working copy's git folder names it. `tmux`: the step runs in the session `step-<step>-<attempt>` of the working copy's own `tmux` server, `bernard-<cksum of the working copy's path>`.
- Every step, a skill's or a command's, writes its step folder, `<scratch>/steps/<step>-<attempt>/`, whatever its supervisor: `launch.sh`, `stream.jsonl`, `stderr`, the `exit` code `launch.sh` writes once the step ends, the `checkpoint` its write scope is checked against, a command's `result.json`, and `supervisor`, which names what ran it. A crashed attempt's step folder is removed.
- The runner follows a step the same way under both supervisors: it polls its step folder every two seconds at most. A step whose stream does not grow for its `maxSilence` is stopped, whether it is silent or its working copy cannot be reached.
- A step's start stops the steps both supervisors left in its working copy: the step sessions, when `tmux` is there, and the process the pid file names, such as a `claude -p` a killed run orphaned.
- A run stopped by a signal, Ctrl-C or `kill <pid>`, starts no step and settles none any more, then stops the steps run attached to it, for 10 seconds at most: the attempt it stopped is no crash of its own and has no retry, and a resumed run finds it as a step left without a result. A second signal exits at once.
- On `bernard resume`, the runner reads the step folder of a step left without a result. A step whose `exit` is there is read, whatever ran it. One `none` ran is stopped and runs again as a crash. One `tmux` ran is followed while its session runs, and runs again as a crash once it ended without an `exit`. One whose `tmux` is gone runs again as a crash with a warning, on Coder, where a rebuilt image took the step with it. A step with no step folder runs again as a crash. A worktree's setup runs only as a step starts there, once the steps left in it are stopped and before the checkpoint of its write scope: never to read a record, to rejoin a step or to check its write scope, so never under a step that still runs, and never charged to the step. The progress and the viewer mark a rejoined attempt, and show each attempt's supervisor.
- A local `tmux` that is gone, under a step `tmux` ran, leaves `bernard resume` unable to tell whether the step still runs, and to stop it. At a terminal it asks: install `tmux` and rejoin the step, restart the step attached, or cancel. Without one it refuses, changing nothing; `--restart-attached` takes the second answer. The viewer offers the same three before it starts the resume.
- `tmux` missing as a run starts: at a terminal, the local runner offers to install it with the machine's package manager, to run attached this time, or to stop asking by writing `supervisor: 'none'` into `.factory/factory.local.ts`, once confirmed. Without a terminal, its steps run attached with one warning in the progress. A Coder workspace without `tmux` runs its steps attached, with one warning per workspace and run.

## Consequences

- No project needs `tmux`. One that sets `tmux` gets steps that survive a stopped run, a sleeping laptop or a dropped connection; the core Coder template ships it in its image.
- Under `none`, a stopped run runs its steps again as crashes, as before this decision.
- Another supervisor, such as `systemd-run`, `nohup` or one for Windows, is one more adapter of the port.
- A run killed while a `tmux` step runs leaves the step running in its working copy until it ends, or until the next step starts there.
- The session log of a rejoined step holds its whole stream again, under the new attempt id.
- CI installs `tmux`, so that the tests run both supervisors.
