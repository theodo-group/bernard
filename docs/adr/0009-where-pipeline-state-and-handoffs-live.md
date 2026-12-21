# Where pipeline state and handoffs live

Superseded by ADR-0063 · 2026-10-05

## Context

Pipeline state and handoffs are files in the project repo, in each feature's folder, not in a database. This needs no infrastructure, can be reviewed in PRs, and matches how both existing factories already work.

## Criteria

1. **No infrastructure**: files in the project repo need no infrastructure.
2. **Reviewable in PRs**: pipeline state and handoffs can be reviewed in PRs.
3. **Like the existing factories**: both existing factories already work this way.
4. **Upgrades with a feature in flight**: a project always has a feature in flight.
5. **Paths without configuration**: with a layout configured per project, every skill and every step would have to resolve paths through configuration, for a cosmetic gain.

## Options

- **No migrations: finish in-flight features before a major upgrade.** A project always has a feature in flight (4).
- **Files in the project repo, in a canonical layout, migrated by `bernard sync`.** Files in each feature's folder, not in a database, need no infrastructure (1), can be reviewed in PRs (2), and match how both existing factories already work (3). A breaking contract change ships with a migration that `bernard sync` applies in place (4), and the core defines the layout (5).
- **A layout configured per project.** Every skill and every step would have to resolve paths through configuration, for a cosmetic gain (5).

## Comparison

| Option | 1. No infrastructure | 2. Reviewable | 3. Like existing | 4. Upgrades in flight | 5. Paths without config |
| --- | --- | --- | --- | --- | --- |
| No migrations | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| Files in the repo, canonical layout, migrated | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| A layout configured per project | 🟢 | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Files in the project repo, in a canonical layout, migrated by `bernard sync`. The core defines a canonical layout (with a configurable root): a feature has one PRD and one migration plan, the plan is split into tickets, and a PR delivers one or more tickets.

Every state file carries a `schemaVersion`. A breaking contract change ships in a major version, together with a migration that `bernard sync` applies in place. Handoffs carry none until a project outside this repo consumes the factory: nothing reads it, and git history versions their schemas (ADR-0025).
