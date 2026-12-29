# Where adapters live

Accepted · 2026-11-02

## Context

Code tied to one outside tool (Coder, the local runner, Jira, `gh`, git) sits next to what the factory does (`init`, `sync`, `run`, `status`). `packages/cli/src/runners/` holds the `runner` port (`runner.ts`) and the logic every runner shares (`git.ts`) next to the adapters for Coder (`coder*.ts`) and the local runner (`local.ts`, ADR-0030), and the port wires those adapters itself: `createRunner` imports `createCoderRunner` and `createLocalRunner`. `packages/cli/src/trackers/` does the same for the tracker: `createTracker` in `trackers/tracker.ts` imports the Jira adapter. The ports of ADR-0004 keep tool names out of the core, but the layout does not show which file names a tool, so nothing stops a capability from importing an adapter.

## Criteria

1. **The tool's code shows**: the layout does not show which file names a tool, so nothing tells a capability from a tool.
2. **An enforced boundary**: nothing stops a capability from importing an adapter, and without a lint rule the boundary would erode with the first such import.
3. **The port wires no adapter**: `createRunner` and `createTracker` import their adapters, so the port wires the adapters itself.
4. **Light structure**: a package per adapter is too heavy for files the CLI alone uses.

## Options

- **Adapters in the folder of their port, as `runners/coder.ts`.** The port then wires the adapters itself (3), and nothing tells a capability from a tool (1).
- **A folder per outside tool, `<package>/src/adapters/<tool>/`, with a lint rule.** Each outside tool gets a folder of its own (1), a `noRestrictedImports` override in `biome.json` enforces the boundary (2), and only the entry point, `bin.ts`, wires adapters (3). Adding an adapter is a new folder plus one case in `bin.ts` (4).
- **One package per adapter.** Too heavy for files the CLI alone uses (4). A package per harness already exists (ADR-0002), and each harness is a whole product of its own.
- **A convention without a lint rule.** Nothing would catch a capability importing an adapter, and the boundary would erode with the first such import (2).

## Comparison

| Option | 1. Tool shows | 2. Enforced | 3. Port wires none | 4. Light |
| --- | --- | --- | --- | --- |
| Adapters in the port's folder | 🔴 | ⚪ | 🔴 | 🟢 |
| `adapters/<tool>/` with a lint rule | 🟢 | 🟢 | 🟢 | 🟢 |
| One package per adapter | 🟢 | 🟢 | ⚪ | 🔴 |
| A convention without a lint rule | 🟢 | 🔴 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A folder per outside tool, with a lint rule: it alone meets the four criteria.

An adapter lives in the folder of its tool, apart from the capabilities, which are what the factory does, and from the ports with the logic every adapter shares. In the CLI, a capability never imports an adapter, an adapter never imports another one, and only the entry point wires them. A lint rule enforces the boundary on production code: a test may import an adapter to test it.

## Consequences

- Adding an adapter is a new folder and its wiring in the entry point.
- The capabilities receive the adapters they use, so a test can pass a fake one.
