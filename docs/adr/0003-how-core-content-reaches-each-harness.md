# How core content reaches each harness

Superseded by ADR-0078 · 2026-12-21

## Context

Core content (skills, agents, hook scripts) is written once in a harness-neutral format.

## Criteria

1. **Native on Pi**: slots resolved at runtime through `` !`cmd` `` injection don't exist in Pi, and Pi would otherwise depend on a young third-party bridge.
2. **No duplication**: two native trees maintained by hand duplicate the core.
3. **Reviewable upgrades**: reviewers see what a core upgrade changes in the prompts.
4. **No install step**: otherwise every machine and every CI job needs an install step.

## Options

- **A native Claude Code plugin, loaded into Pi through a community bridge.** Slots resolved at runtime through `` !`cmd` `` injection don't exist in Pi, and Pi would depend on a young third-party bridge (1).
- **A neutral source, rendered per harness, output committed.** Core content is written once in a harness-neutral format (2). `bernard sync` fills the slots and writes the native files of the project's harness (1). The rendered files are committed (4), so a core upgrade arrives as a PR showing the exact diff of the project's prompts (3).
- **Two native trees maintained by hand.** Duplication (2).
- **Render at install time and gitignore the output, as one existing factory does.** Every machine and every CI job then needs an install step (4), and reviewers can't see what a core upgrade changes in the prompts (3).

## Comparison

| Option | 1. Native on Pi | 2. No duplication | 3. Reviewable upgrades | 4. No install step |
| --- | --- | --- | --- | --- |
| Claude Code plugin through a bridge | 🔴 | 🟢 | ⚪ | ⚪ |
| Neutral source, rendered, committed | 🟢 | 🟢 | 🟢 | 🟢 |
| Two native trees by hand | 🟢 | 🔴 | ⚪ | ⚪ |
| Render at install time | 🟢 | 🟢 | 🔴 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A neutral source, rendered per harness, output committed. `bernard sync` assembles the core, the adapters and the project's overlay, fills the slots, and writes the native files of the project's harness (`.claude/` or `.pi/`). The rendered files are committed, and CI runs `bernard sync --check` to reject hand edits. Sync overwrites or deletes only the files its lock lists, unchanged since the last sync. It refuses any other file at a path it generates or deletes, and then writes nothing.

## Consequences

- We don't use the Claude Code plugin marketplace.
- A core upgrade arrives as a PR showing the exact diff of the project's prompts.
