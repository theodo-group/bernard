# Where adapters live

Accepted · 2026-11-02

## Context

Code tied to one outside tool (Coder, the local runner, Jira, `gh`, git) sits next to what the factory does (`init`, `sync`, `run`, `status`). `packages/cli/src/runners/` holds the `runner` port (`runner.ts`) and the logic every runner shares (`git.ts`) next to the adapters for Coder (`coder*.ts`) and the local runner (`local.ts`, ADR-0030), and the port wires those adapters itself: `createRunner` imports `createCoderRunner` and `createLocalRunner`. `packages/cli/src/trackers/` does the same for the tracker: `createTracker` in `trackers/tracker.ts` imports the Jira adapter (ADR-0035). The orchestrator's `types.ts`, `nodes.ts` and `record.ts` each hold several concepts. The ports of ADR-0004 keep tool names out of the core, but the layout does not show which file names a tool, so nothing stops a capability from importing an adapter.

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

A folder per outside tool, `<package>/src/adapters/<tool>/`, with a lint rule.

- **An adapter lives in `<package>/src/adapters/<tool>/`, one folder per outside tool.** The CLI has `adapters/coder/` (`runner.ts`, `agent.ts`, `cli.ts`, `setup.ts`, `local-server.ts`: the local Coder server is Coder tooling), `adapters/jira/` (`tracker.ts`, `adf.ts`: ADF is Jira's document format), `adapters/github/` (`tracker.ts`, `env.ts`, `token.ts` (the `gh auth token` fallback) for the tracker, beside `forge.ts`), `adapters/asana/` (`tracker.ts`, `env.ts`, `api.ts`, `html.ts`: the rich text of a task's notes), `adapters/local/runner.ts`, the local runner (ADR-0030), and the forges' `adapters/github/forge.ts`, `adapters/gitlab/forge.ts` and `adapters/azure-devops/forge.ts` (ADR-0027).
- **A capability never imports an adapter.** The capabilities are the code of what the factory does (`init`, `sync`, `run`, `status`, the orchestrator) and the ports with the logic every adapter shares: `runners/runner.ts`, `runners/git.ts`, `trackers/tracker.ts`, `trackers/mirror.ts`, `forges/forge.ts`.
- **An adapter never imports another adapter.**
- **Only the entry point wires adapters.** `packages/cli/src/bin.ts` holds `createRunner` and `createTracker` and passes them to `run`, and `createForge`, whose forge it passes to `merge` and `ready-for-review`.
- **Tests may import an adapter to test it.** The rule binds production source.
- **A `noRestrictedImports` override in `biome.json` enforces the boundary**, as it already does between packages.
- **One concept per file.** A file holds one concept, named by the file: its type, its schema and the functions that act on it. Utils files (small helpers, shared types) are exempt. A file that needs a section comment to separate two ideas is two files. The `review-quality` agent flags an export whose noun does not match its file's, and such a file.

## Consequences

- Adding an adapter is a new folder plus one case in `bin.ts`.
- `run` takes the factories as options, so a test can pass a fake runner or tracker.
- Files move with `git mv`, so their history follows.
- The orchestrator has more, smaller files.
