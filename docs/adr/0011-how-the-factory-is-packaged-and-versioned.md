# How the factory is packaged and versioned

Accepted · 2026-10-05

## Context

This repo is a pnpm monorepo, published as a single npm package, `@theodo/bernard`.

## Criteria

1. **No compatibility matrix**: independent versions would make us maintain one.
2. **Bundled for Pi**: Pi has no dependency resolution between packages, so bundling is needed anyway.
3. **Standard tooling**: npm already provides semver, lockfiles and upgrade bots.

## Options

- **Independent versions per package.** We would have to maintain a compatibility matrix (1). Pi also has no dependency resolution between packages, so bundling is needed anyway (2).
- **One npm package, one version.** A single npm package, `@theodo/bernard`: the core, the orchestrator, the adapters and the harness support share one semver and one changelog (1, 2). Projects pin the version in `.factory/package.json` and receive upgrades through Renovate or Dependabot (3).
- **Git tags fetched by a custom CLI, as one existing factory does.** npm already provides semver, lockfiles and upgrade bots (3).

## Comparison

| Option | 1. No matrix | 2. Bundled for Pi | 3. Standard tooling |
| --- | --- | --- | --- |
| Independent versions | 🔴 | 🔴 | 🟢 |
| One package, one version | 🟢 | 🟢 | 🟢 |
| Git tags and a custom CLI | ⚪ | ⚪ | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

One npm package, one version. The core, the orchestrator, the adapters and the harness support share one semver and one changelog. Projects pin the version in `.factory/package.json`, which keeps non-JS projects clean, and receive upgrades through Renovate or Dependabot.

Each version is published on npmjs.com (ADR-0035).
