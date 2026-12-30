# Where the orchestrator runs

Accepted · 2026-11-10

## Context

ADR-0005 made the orchestrator an external process, but left where it runs open. Today `bernard run` drives the pipeline from the terminal that launches it: a network cut or a laptop going to sleep stops the run, and it can be neither followed nor fed from anywhere else. A run already stops when it waits on a human, and `bernard resume <feature> --event …` replays the records committed in git (ADR-0020): the run's state is in git, not in the process. Steps already run detached in `tmux` sessions of their workspace (ADR-0021).

## Criteria

1. **Survives the developer's machine**: closing the laptop or losing the network does not stop a run.
2. **Nothing new to operate**: no server, daemon or forge setup a project must install and keep alive.
3. **Close to the steps**: the orchestrator reaches the steps' working copies without crossing the internet for every poll.
4. **Fed and followed from anywhere**: a human sends events to the run and watches its sessions live, with or without a telemetry backend.
5. **Simple** (CLAUDE.md): one place to run, the same behaviour on every runner.

## Options

- **The developer's terminal, in the foreground (today).** Fails 1 and 4. Meets 2 and 5.
- **A CI job per event.** A forge workflow runs `run` or `resume` on each forge event, and exits when the run waits. Meets 1. Every project installs and secures the workflow, and the job's credentials (2). Steps on Coder are polled from the CI runner over the internet (3). Job time limits cap a long chain of steps.
- **A long-lived daemon.** A process waits for events and carries on. Meets 1 and 3, but someone keeps it alive and restarts it, and events must reach a live process (2, 5).
- **A hosted service.** A Bernard server takes webhooks and drives runs. Meets 1 and 4, fails 2 and 5.
- **The feature's working copy, detached, exiting on each wait.** The orchestrator runs where the feature's steps run: the feature's Coder workspace with the Coder runner, the machine holding the checkout with the local runner. `bernard run` starts it in a `tmux` session there and returns (1). It exits whenever the run waits on a human, and a resume starts it again in the same place from the records (2). On Coder it sits beside the tickets' workspaces (3). The CLI sends events and reads the sessions over `coder ssh` (4). The runner picks the host, so there is nothing to configure (5).

## Comparison

| Option | 1. Survives the laptop | 2. Nothing to operate | 3. Close to the steps | 4. From anywhere | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| Terminal, foreground | 🔴 | 🟢 | 🟠 | 🔴 | 🟢 |
| CI job per event | 🟢 | 🔴 | 🟠 | 🟠 | 🟠 |
| Long-lived daemon | 🟢 | 🔴 | 🟢 | 🟢 | 🔴 |
| Hosted service | 🟢 | 🔴 | 🟠 | 🟢 | 🔴 |
| The feature's working copy | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The feature's working copy, detached, exiting on each wait. The runner picks the host: no field of the overlay places the orchestrator.

- `bernard run` starts the orchestrator detached in the feature's working copy, on both runners, and returns, unless it is asked to stay in the foreground. Following it is a command of its own.
- The lock of ADR-0046 is taken where the orchestrator runs, so on Coder it guards the feature's workspace, whichever machine sent the command.
- The orchestrator exits whenever the run waits on a human. Nothing is kept alive between events.
- A resume sent from the developer's machine starts in the same working copy. A forge workflow that sends it on forge events is left for later.
- The harness's login at the developer's terminal is forwarded to the run. Other credentials come from the working copy, or are forwarded only when asked.
- The viewer reads a run from its working copy, so a run is followed live with no telemetry backend.

## Consequences

- With Coder, the developer's machine only launches, feeds and reads a run: it holds no run state, unless the run stays in the foreground.
- On Coder, the feature's workspace must stay reachable for a resume, which starts it again when stopped.
- With the local runner, the machine holding the checkout may be a VM or a CI runner: the run behaves the same.
