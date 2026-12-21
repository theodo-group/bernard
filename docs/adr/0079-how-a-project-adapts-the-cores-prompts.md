# How a project adapts the core's prompts

Accepted · 2026-12-21

## Context

A project adapts the core through an overlay (ADR-0010): Handlebars templates with slots it fills, fragments the core's skills share, and declared overrides that replace a whole core skill, flagged when the core version changes.

Prompts are now values built in code and injected at launch (ADR-0078). A template language has no template left to render, and three ways to change a core prompt, a slot, a fragment and an override, are more than a project needs. The core's graphs and segments are exported values, so a project that wants a different prompt in one of them can already rebuild it with its own.

## Criteria

1. **Explicit at the call site**: a step shows what it is given, rather than the core reading values from files behind it.
2. **Checked when the config loads**: an unknown, missing or mistyped value fails before a run.
3. **No template language**: prompts are written in the config's language only.
4. **No silent copies**: a project that changes a core prompt should not copy it and drift away from its upstream unnoticed.

## Options

- **The Handlebars overlay**, the current way: slots, fragments and declared overrides. Slots are filled from files no step names (1), checked at the render rather than at the load (2), in a template language (3). Overrides are declared and flagged when the core changes (4).
- **Parameters only.** A core prompt changes only through the values each call gives it (1, 2, 3). A value many prompts share, such as the command that runs the checks, is repeated on every call, and a project that wants other text copies the prompt whole, with nothing to tell it the core's changed (4).
- **Parameters and slots, and replacement through the exported graphs.** A call gives a prompt its parameters (1). Slots are the project's values for the text the core's prompts share, fragments included, each with the core's default or none: a project fills them once, typed and checked at the load (2), in the config's language (3). A project that wants another prompt rebuilds the graph or segment from the core's export with its own (1). It extends a slot's default rather than copying the text, but a prompt it writes whole drifts with no warning (4).
- **Keep the overlay beside the new prompts.** Every existing overlay keeps working, but a prompt changes through two systems, one of them hidden from the call (1), one checked only at the render (2), one in a template language (3). Overrides stay flagged (4).

## Comparison

| Option | 1. Explicit | 2. Checked at load | 3. No template language | 4. No silent copies |
| --- | --- | --- | --- | --- |
| The Handlebars overlay | 🔴 | 🟠 | 🔴 | 🟢 |
| Parameters only | 🟢 | 🟢 | 🟢 | 🔴 |
| Parameters and slots, replacement through the exported graphs | 🟠 | 🟢 | 🟢 | 🟠 |
| Keep the overlay beside the new prompts | 🔴 | 🔴 | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Parameters and slots, and replacement through the exported graphs: the only option that meets the first three criteria without making every project copy a prompt to change a shared line of it.

- **A call gives a core prompt its parameters**, the values of that step.
- **Slots hold the text the core's prompts share.** The core declares each slot, with a default or with none; a fragment is a slot with a default. The project fills them once, and a slot with no default must be filled. A project may declare slots of its own for its own prompts.
- **A prompt reads the slots it is resolved with**, the same for every step and every skill.
- **No override.** A project that wants another prompt in a core graph or segment rebuilds it from the core's export, with its prompt in the step.
- **No template language.** Handlebars and the skill variants go.

## Consequences

- A project changes a shared line of the core, such as how tests are written, in one place, and every core prompt that reads it follows.
- A project can extend a slot's default instead of rewriting it, so it keeps the core's text as it changes.
- A prompt a project writes whole is the project's: no warning tells it the core's prompt changed.
- A slot is project-wide and lives in git, so a run records only the parameters of each step.
- Supersedes ADR-0010.
