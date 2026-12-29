# How the run viewer reads its runs

Accepted · 2026-10-28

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

The viewer in the core, reading through a telemetry port in `packages/telemetry`. The viewer moves into the core, and the telemetry port of ADR-0004 gets its first shape:

- A run writes through the port what the viewer shows: its trace, its machines, each actor's latest snapshot and each session's log. The project's config says which adapter keeps it.
- The viewer's server reads the runs back through the same port. By default, they are kept in files that git ignores.
- An attempt is named by an id in the trace and the port, not by the path of its log on the machine that ran it.
- The live Coder workspaces give way to the environments the trace records, and the app's git history and ticket documents leave the viewer: they belong to the forge and the records, not to a run.
- The viewer ships built with the package: a project installs none of its front-end dependencies (ADR-0035).

## Consequences

- An adapter that sends the runs elsewhere, such as an observability backend or a store the remote orchestrator writes to, implements the same port, and the viewer follows it without a change.
- How an adapter lays out what it keeps is its own, not a contract.
