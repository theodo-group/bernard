# How the viewer drives a run

Accepted, amended by ADR-0061 · 2026-11-16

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

- `packages/viewer/shared/actions.ts` types the actions, `run({ feature, pipeline, fresh })` and `resume({ feature, ticket, event })`, and the pipelines a new run may take. `bernard view` builds them in `packages/cli/src/viewer/actions.ts` and passes them to `serveViewer`. `pnpm dev:viewer` passes none: its page shows no action.
- The routes are `GET /api/actions`, `POST /api/run` and `POST /api/resume`, on the server bound to `127.0.0.1` that answers only its own host. A `POST` whose `Origin` is not the viewer's own is refused, and so is one whose body is not JSON. Bodies are parsed with Zod (ADR-0040). `resume` names a run: only the newest run of its chain carries actions, and the event is checked against the feature's records, with `bernard resume`'s own refusal, before the launch starts its run session.
- An action runs the preflight of `bernard run -d` with no terminal and `--yes` off, so it never pushes a Coder template. It reads the feature's records first: `run` refuses a feature that has one unless `fresh`, and `resume` refuses an event the records do not wait on. It then starts the run with today's detached start (`packages/cli/src/detached.ts`). A feature another process drives is refused with ADR-0046's lock message.
- The credentials are the one thing the viewer asks for, and it asks in the terminal behind `bernard view`, never on the page: started at a terminal, `bernard view` logs in to the harness as it starts, as `bernard run` does, and its actions start their runs with those credentials. A launch refused on a missing or rejected credential says to restart `bernard view` at a terminal.
- The telemetry's snapshot gains `waiting`: on a gate and the events it takes, on answers and the open questions, or on a retry and its error or reason, as `bernard status` reads it.

## Consequences

- Amended later: `stop({ feature })` sends `SIGTERM` to the one process holding the feature's lock, through `POST /api/stop`, which names a feature and never a pid. The run ends through its own signal path, exit 143 with no crash and no line added to its trace, and `bernard resume` carries on from it. A lock's holder is its pid only while that pid lives and started before the lock was taken, one rule for `stop`, `GET /api/driven` and `bernard run`: a feature with no holder, or a stale one whose pid the OS reused, is refused as `idle`, `409`, and one whose holder `ps` cannot check as `unknown`, naming `ps`. A stopped run writes no end: the viewer lists it `interrupted` once the process it signalled no longer holds the lock, so the page offers *Reprendre* at once. A feature name must name a single folder, with no `/` or `\`, so a request cannot reach a lock outside the locks folder: `400`.
- Amended later: when the checkout's lock is free, `stop` asks the run host, which signals the process of the feature's run session only while it holds the lock there, in one script; with none, `idle`. `GET /api/driven` also lists a feature its run session drives on the run host, asking only for the features of runs with no end, each answer kept 10 s; a host that cannot be reached counts as driving nothing.
- Amended by ADR-0061: a launch ends once a run lists the pid of its process and its feature, the run being opened before the preparation.

- Running the orchestrator remotely swaps the detached start for the tmux one behind the same actions, without touching the viewer.
- A run written before has no `waiting` in its snapshots: its page shows no answer, only *Reprendre* once it stopped.
- The viewer no longer only reads: a bug in a write route starts a run. The guards are tested on the API.
- A browser page on the same machine cannot drive a run, but a local process can: the viewer trusts the machine it runs on, as the CLI does.
