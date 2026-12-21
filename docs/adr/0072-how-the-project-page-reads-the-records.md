# How the project page reads the records

Accepted · 2026-12-01

## Context

ADR-0031 made the viewer show only what the telemetry holds, and left the records unread for now. The project page answers questions no run holds: every feature of the project, its state, its cost and time, and how each step fares over all of them. Those live in the records (ADR-0063), which `bernard status` and `bernard digest` already read through `adapters.records`. ADR-0050 faced the same limit for the actions and injected them.

## Criteria

1. **No import of the CLI**: the viewer's server must not import the CLI that bundles it (ADR-0031).
2. **One source of truth**: the page's states and rates are those of `bernard status` and `bernard digest`.
3. **Telemetry stays the run pages' source**: the run and feature pages keep reading the telemetry.
4. **Simple**.

## Options

- **The viewer's server reads the records itself.** It would import the records readers and the orchestrator's replay, which breaks 1 and duplicates the rules of `status` (2).
- **The page derives its aggregates from the telemetry.** Telemetry holds runs, not the features' tickets and their attempts across runs, and a feature never run from this machine would be missing (2).
- **A typed `readProject` function handed to the server.** `bernard view` builds it in the CLI from the records and `status`'s rules, and passes it to `serveViewer` as it passes `actions` (1, 2). The viewer types its payload and filters in `packages/viewer/shared/project.ts` and serves `GET /api/project` (3, 4).

## Comparison

| Option | 1. No CLI import | 2. One truth | 3. Telemetry for runs | 4. Simple |
| --- | --- | --- | --- | --- |
| The server reads the records | 🔴 | 🔴 | 🟢 | 🟠 |
| Aggregates from the telemetry | 🟢 | 🔴 | 🟢 | 🟠 |
| A `readProject` function | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A typed `readProject` function handed to the server. This amends ADR-0031: the viewer's API reads the records, through a function the CLI injects, for the project page alone.

- `bernard view` builds `readProject` in `packages/cli/src/project-page.ts` and passes it to `serveViewer`. `pnpm dev:viewer` passes none: `GET /api/project` answers `404`.
- The payload holds the config summary (adapters by type alone), one row per feature, totals, step profiles and the features it skipped with their reason. The query's `state`, `from` and `to` filter the features, and the totals and profiles follow them.
- The records are read once per reading: the page opens one, and each *Refresh* opens a new one. A filter narrows what that reading holds, and a read that fails is done again.

## Consequences

- The viewer still imports no CLI code, and the run and feature pages still read the telemetry.
- A new reading of the project page fetches the records branch, which a run page does not.
