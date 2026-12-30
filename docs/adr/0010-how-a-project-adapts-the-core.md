# How a project adapts the core

Superseded by ADR-0079 · 2026-12-21

## Context

A project's customization lives in `.factory/`, configured by a typed `factory.config.ts`.

## Criteria

1. **No silent copies**: teams would otherwise copy core content silently, which is how one existing factory's copied skills drifted away from their upstream.
2. **No home-made parser**: slots as Markdown comment markers need a home-made parser for the same result.
3. **Config in TypeScript**: steps are written in TypeScript anyway.

## Options

- **Forbidding overrides.** Teams would copy core content silently. That is how one existing factory's copied skills drifted away from their upstream (1).
- **An overlay with Handlebars slots, declared overrides and a TypeScript config.** Replacing a whole core skill or agent is allowed only as a declared `override` with a reason, and `bernard sync` flags it whenever the core version of that item changes (1). Templates use Handlebars (2). The overlay is configured by a typed `factory.config.ts` (3).
- **Slots as Markdown comment markers.** A home-made parser for the same result (2).
- **A YAML config.** Steps are written in TypeScript anyway (3).

## Comparison

| Option | 1. No silent copies | 2. No home-made parser | 3. Config in TypeScript |
| --- | --- | --- | --- |
| Forbidding overrides | 🔴 | ⚪ | ⚪ |
| Overlay with declared overrides | 🟢 | 🟢 | 🟢 |
| Markdown comment slots | ⚪ | 🔴 | ⚪ |
| A YAML config | ⚪ | ⚪ | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

An overlay with Handlebars slots, declared overrides and a TypeScript config. An overlay can:

- fill slots;
- set parameters: deliverable language, artifact root, model per step, gate policies;
- add skills, agents and steps;
- edit the pipeline.

An overlay also extends what a step hands off, and never loosens it (ADR-0025).

Replacing a whole core skill or agent is allowed only as a declared `override` with a reason. `bernard sync` flags it whenever the core version of that item changes.

Templates use Handlebars in strict mode: `{{var}}`, `{{#slot "name"}}default{{/slot}}` and `{{> fragment}}`. An unknown slot or variable fails the render.

## Consequences

- An overlay tightens a core step's contract without overriding its skill: a field it adds is constrained in the session.
- The vocabulary is core, adapter and overlay. We avoid "plugin", which means a Claude Code distribution unit.
