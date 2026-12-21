# When code lands

Accepted · 2026-10-07

## Context

A lesson learned on one project's factory comes in with the code that applies it, not ahead of it.

## Criteria

1. **Designed against a consumer**: a contract with no consumer is designed blind.
2. **Projects keep their terms open**: an early contract fixes vocabulary and policy that projects should keep open.
3. **Checked by a machine**: an unused export is cheap to add and easy to miss in review.

## Options

- **Publish target contracts early so projects converge on them.** A contract with no consumer is designed blind (1), and it fixes vocabulary and policy that projects should keep open (2).
- **Code only with a production consumer, checked by knip in CI.** A lesson learned on one project's factory comes in with the code that applies it, not ahead of it (1, 2). `pnpm check:consumers` runs knip in CI and fails on an unused file, export or dependency, but the baseline ignores whole files, so a new unused export in a listed file is not caught until the file leaves the list (3).
- **Review the rule by hand.** An unused export is cheap to add and easy to miss in review (3).

## Comparison

| Option | 1. Against a consumer | 2. Terms kept open | 3. Machine-checked |
| --- | --- | --- | --- |
| Publish contracts early | 🔴 | 🔴 | ⚪ |
| A consumer, checked by knip | 🟢 | 🟢 | 🟠 |
| Review the rule by hand | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Code only with a production consumer, checked by knip in CI. A contract, schema or helper enters the framework only when production source uses it: a step, a driver, the orchestrator or the CLI. Tests do not count.

`pnpm check:consumers` runs knip in production mode in CI and fails on an unused file, export or dependency. Exports that predate the rule are listed in `knip.json`; the list only shrinks, and `pnpm check:knip-baseline` fails a change that adds to it.

## Consequences

- A brick from one project's factory ships with its first consumer, or waits.
- The public overlay API, such as `defineConfig`, is used by project config files outside the repo, so it stays in the baseline.
- The baseline ignores whole files, so a new unused export in a listed file is not caught until the file leaves the list.
