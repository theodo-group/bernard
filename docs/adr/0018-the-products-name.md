# The product's name

Accepted · 2026-10-20

## Context

The product is named **Bernard the taktician**, after the hermit crab already drawn in `docs/assets/bernard.svg`.

## Criteria

1. **A name, not a description**: "AI-Mod Factory" is a description, not a name.
2. **The mascot's identity**: the mascot already carried the identity.
3. **A folder names what it holds**: `.factory/` holds a project's factory overlay, not the product.

## Options

- **Keep "AI-Mod Factory".** A description, not a name (1), and the mascot already carried the identity (2).
- **Bernard the taktician, keeping `.factory/`.** A name, after the hermit crab already drawn in `docs/assets/bernard.svg` (1, 2), while `.factory/` still holds a project's factory overlay (3).
- **Rename `.factory/` to `.bernard/` too.** The folder names what it holds, a project's factory overlay, not the product (3).

## Comparison

| Option | 1. A name | 2. The mascot | 3. Folder names its content |
| --- | --- | --- | --- |
| Keep "AI-Mod Factory" | 🔴 | 🔴 | ⚪ |
| Bernard, keeping `.factory/` | 🟢 | 🟢 | 🟢 |
| Rename `.factory/` too | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Bernard the taktician, keeping `.factory/`. Bernard's CLI is `bernard`: `bernard sync`, `bernard pipeline`, `bernard run`. Its workspace packages are named under the `@bernard/` scope and stay private. The package it publishes is `@theodo/bernard`, under the scope of Theodo's npm organisation (ADR-0011).

The name replaces "AI-Mod Factory" everywhere the product names itself: the README, `CONTEXT.md`, the header of every rendered file, the demo, the CLI's usage.

"Factory" stays a word of the vocabulary: the core, the overlays and the pipeline still make up a factory, and a project's overlay still lives in `.factory/`, configured by `factory.config.ts`. Renaming `.factory/` to `.bernard/` is ruled out for now.

## Consequences

- The GitHub repo `theodo-group/ai-mod-factory` keeps its slug until it is renamed on GitHub; `docs/github.md` follows when it is.
