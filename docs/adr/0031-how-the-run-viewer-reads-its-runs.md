# How the run viewer reads its runs

Accepted, amended by ADR-0032, ADR-0035, ADR-0050, ADR-0061, ADR-0062, ADR-0072 and ADR-0073 · 2026-10-28

## Context

The run viewer lived in `demo/viewer`, a project of its own, and read the demo's files: the trace `bernard run --out` wrote, the local Coder's workspaces and the app's bare repository. No other project could watch its runs, and a viewer that reads files works only next to the orchestrator that writes them, which breaks once the orchestrator runs remotely.

## Criteria

1. **Works with a remote orchestrator**: a viewer that reads files works only next to the orchestrator that writes them, which breaks once the orchestrator runs remotely.
2. **Any project can watch its runs**: the viewer read the demo's files, so no other project could watch its runs.
3. **Holds what the viewer shows**: the sessions' logs and the machines' snapshots make most of the viewer.
4. **No import of the CLI**: the viewer's server reads through the port, and the viewer must not import the CLI that bundles it.

## Options

- **Keep reading the run's files, from a folder passed to `bernard view`.** It ties the viewer to the machine that runs the orchestrator, the very tie a remote orchestrator breaks (1).
- **The viewer in the core, reading through a telemetry port in `packages/telemetry`.** `bernard run` writes a run through the port, each actor's latest snapshot and each session's log included (3), and `bernard view` reads it back through the same port, so nothing in the viewer names a file. A project's `adapters.telemetry` says where its runs go (2), and an adapter that sends them to a store the remote orchestrator writes to implements the same port, which `bernard view` follows without a change (1). The port lives in `packages/telemetry`, not in the CLI that bundles the viewer (4).
- **Read the runs from the records committed on each ticket's branch (ADR-0017).** The records hold every attempt and its handoff, but not the sessions' logs nor the machines' snapshots, which make most of the viewer (3).
- **The port in `packages/cli`, next to the runner's.** The viewer's server reads through it, and the viewer must not import the CLI that bundles it (4).
- **Keep the Coder workspaces and the app's history in the viewer.** They are the demo's, read with its own Coder sign-in and bare repository. A project's viewer would show another project's Coder, or nothing (2).

## Comparison

| Option | 1. Remote orchestrator | 2. Any project | 3. Logs and snapshots | 4. No CLI import |
| --- | --- | --- | --- | --- |
| Read files from a folder | 🔴 | ⚪ | 🟢 | ⚪ |
| Telemetry port | 🟢 | 🟢 | 🟢 | 🟢 |
| Read the records | 🟢 | 🟢 | 🔴 | ⚪ |
| The port in `packages/cli` | 🟢 | 🟢 | 🟢 | 🔴 |
| Keep Coder and the app's history | ⚪ | 🔴 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The viewer in the core, reading through a telemetry port in `packages/telemetry`. The viewer moves into the core as `packages/viewer`, and the telemetry port of ADR-0004 gets its first shape, in `packages/telemetry`:

- `bernard run` and `bernard resume` write a run through the port: its trace, its machines, each actor's latest snapshot, and each session's readable log and raw output. `--out` is gone: the project's `adapters.telemetry` says where runs go.
- `bernard view` serves the viewer's built page and its API, and the API reads the runs back through the same port: the runs, a stream's lines so far, a stream followed live, the machines and the snapshots. Nothing in the viewer names a file.
- The default adapter, `jsonl`, keeps each run in its own folder of `dir`, by default `runs/` in the scratch folder that `bernard init` git-ignores, named after the time it started.
- A session is named `<where>/<name>` in the trace and the port, not by the path of its log on the machine that ran it.
- The viewer shows only what the telemetry holds. The live Coder workspaces give way to the environments the trace records, and the app's git history and ticket documents leave the viewer: they belong to the forge and the records, not to a run.
- `pnpm build` builds the page into `dist/viewer/` next to the CLI. The package ships it (ADR-0035). Its React packages are build inputs, `devDependencies` of `packages/viewer`, never installed by a project.

The records committed on each ticket's branch are not read for now: a telemetry adapter may read them later.

## Consequences

- An adapter that sends the runs elsewhere, such as an observability backend or a store the remote orchestrator writes to, implements the same port, and `bernard view` follows it without a change.
- The trace's `step.start` carries `session`, not `log`. A run written before has no `session`: the viewer lists it, but cannot open its sessions' logs.
- `machines.json`, the snapshots and the session logs are the `jsonl` adapter's layout, not a contract: ADR-0028's `machines.json` is now the machines the port stores.
- The demo points its app's telemetry at `demo/runs/`, and `pnpm demo:viewer` runs `bernard view` from the package the replay installed, on the viewer that package ships (ADR-0035).
- A run's trace outlives its host: a branch adapter archives it at each end, and `RunWriter` gets `archive()` (ADR-0073).
