# Which core the factory repo runs

Accepted · 2026-10-14

## Context

This repo is also a project of the factory.

## Criteria

1. **Built with the core it ships**: with a published version, we would build with yesterday's core and learn about a regression only after releasing it.
2. **Committed like any project's**: a project commits what `sync` generates (ADR-0003), and a fresh clone would otherwise have no review until someone syncs.
3. **Tried on real changes**: the fixtures check the rendering, not whether the skills help on real changes.

## Options

- **Pin a published version, as other projects do (ADR-0011).** We would build with yesterday's core and learn about a regression only after releasing it (1).
- **Render the `core/` of the same commit into a committed `.claude/`.** The factory is built with the factory it ships (1, 3), and its `.claude/` is committed like any project's (2). A change to `core/` lands with the change to our own skills and agents, and that diff is part of the review.
- **Leave the generated files uncommitted.** A project commits what `sync` generates (ADR-0003), and a fresh clone would have no review until someone syncs (2).
- **Rely on the fixtures alone.** They check the rendering, not whether the skills help on real changes (3).

## Comparison

| Option | 1. Core it ships | 2. Committed | 3. Real changes |
| --- | --- | --- | --- |
| Pin a published version | 🔴 | ⚪ | ⚪ |
| The same commit's `core/`, committed | 🟢 | 🟢 | 🟢 |
| Generated files uncommitted | ⚪ | 🔴 | ⚪ |
| The fixtures alone | ⚪ | ⚪ | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Render the core of the same commit into a committed `.claude/`. The repo's own overlay targets Claude Code, and `bernard sync` renders into its `.claude/`, committed like any project's. It renders with the core of the same commit, not a published version, so the factory is built with the factory it ships.

CI fails when the committed generated files, the repo's or a fixture's, no longer match what sync renders. A change to the core therefore lands with the change to our own skills and agents, and that diff is part of the review.

## Consequences

- The overlay is an ordinary project's: this repo's settings, slots, skills and pipelines.
- A change to the core that sync cannot render here fails CI like a broken fixture.
