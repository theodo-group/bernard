# How the viewer drives a run

Accepted · 2026-11-16

## Context

ADR-0031 made the viewer read-only: its server reads the runs through the telemetry port and never imports the CLI that bundles it. Once a run stalls, a human answers it with `bernard resume`, at a terminal, although the viewer already shows what waits and why. Driving a run from the page means the viewer's server starts `bernard run` and `bernard resume`, and the page knows what each actor waits on. The snapshots the telemetry keeps hold the state and the context, but not which events a gate takes: the orchestrator asks a live XState snapshot (`can`), and the written snapshot no longer has one.

## Criteria

1. **No import of the CLI**: the viewer must not import the CLI that bundles it (ADR-0031).
2. **Safe on localhost**: a page of another site can send requests to `127.0.0.1`. Reading a run leaks its output, and starting one spends tokens and pushes branches.
3. **One source of truth for waits**: the page shows only the buttons `bernard resume` accepts, from the same rules as `bernard status`.
4. **Never prompts**: no terminal stands behind the page, so where the CLI would ask, the action refuses and names the command to run.
5. **Simple**.

## Options

- **The page runs nothing (today).** A human copies the command from the stalled run's waiting lines into a terminal. It meets 1, 2 and 4 by doing nothing, and fails the need.
- **The viewer's server spawns `bernard` itself.** The server builds the command line and spawns the bin. It knows the CLI's flags and the bin's path, which breaks 1 in spirit, and it duplicates the checks `bernard run -d` does in the foreground (4).
- **A typed actions object handed to the server.** `bernard view` hands the server an `Actions` object, `run` and `resume(event)`, typed in `packages/viewer`, as it hands it the telemetry (1). The CLI implements it with what `bernard run -d` does: the preflight with no terminal (4), then the detached start. The write routes check the request's `Origin` and take JSON bodies only (2). For the waits, the CLI writes in each snapshot what the actor waits on, read with the orchestrator's `actorView` while the snapshot is live (3).
- **The same object, with the page deriving waits from the machines.** The page reads a gate's events in `machines.json`. It duplicates the orchestrator's rules, segments and `BLOCK` included, and drifts from `bernard status` (3, 5).
- **The same object, with the waits read from the records.** A third action reads the feature's records, as `bernard status` does. It is right (3), but fetches the remote on every refresh of the page (5).

## Comparison

| Option | 1. No CLI import | 2. Safe | 3. One truth | 4. Never prompts | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| The page runs nothing | 🟢 | 🟢 | ⚪ | 🟢 | 🟢 |
| The server spawns `bernard` | 🟠 | 🟠 | ⚪ | 🔴 | 🟠 |
| Actions object, waits in the snapshots | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Actions object, waits from the machines | 🟢 | 🟢 | 🔴 | 🟢 | 🔴 |
| Actions object, waits from the records | 🟢 | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A typed actions object handed to the server, with each actor's wait in its snapshot. This amends ADR-0031: the viewer's API writes.

- The viewer declares the actions, to start, resume and stop a run, and `bernard view` hands their implementation to its server. A server handed none drives nothing.
- The write routes answer only the viewer's own page, on localhost.
- A run or a resume it launches goes through the checks a detached run makes, with no terminal: it refuses where the CLI would ask. An answer is checked against the feature's records, with `bernard resume`'s own refusal.
- The credentials are the one thing the viewer asks for, and it asks in the terminal behind `bernard view`, never on the page.
- The run writes in each snapshot what the actor waits on, read by the rules of `bernard status`.

## Consequences

- Running the orchestrator remotely changes how a run is started behind the same actions, without touching the viewer.
- The viewer no longer only reads: a bug in a write route starts a run. The guards are tested on the API.
- A browser page on the same machine cannot drive a run, but a local process can: the viewer trusts the machine it runs on, as the CLI does.
