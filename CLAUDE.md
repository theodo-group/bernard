# CLAUDE.md

This repo is Bernard the taktician, an agentic factory: a shared core (skills, agents, pipeline, orchestrator) that each project adapts to its own context with an overlay in its own `.factory/` folder. This repo is itself one of those projects: its own `.factory/` overlay renders the core into `.claude/`.

## Project stage

Development has just started, and the few projects outside this repo that run a released version upgrade by hand. Rename, reshape or delete contracts, config fields, CLI flags and rendered output freely. Do not add deprecation shims or migration paths.

One exception: what past runs wrote stays readable. A command that only reads records or traces never depends on the schema of the recorded pipeline, and only a resume is strict (ADR-0075). Keep the docs (README, CONTEXT.md, the IDRs, the guides in `docs/`) in step with what changes. An accepted ADR is never edited: a decision that reverses it is a new ADR.

## Principles

- Explicit over implicit.
- Simple over complex.

## Comments

Do not remove existing comments, and do not add new ones, except: a warning, an unusual pattern, a TODO, and the JSDoc of what `@theodo/bernard/config` exposes to projects, which their authors read on hover.

## Tests

Only run the integration tests you touched, `pnpm test:int <path>`: CI runs the whole suite.

## Demo

The demo app (`demo/`) showcases the whole factory. Every feature added to the factory ships with a way to show it there, a demo script or a part of `pnpm demo:replay`, listed under _What it shows_ in `demo/README.md`.

## Where things live

- `CONTRIBUTING.md`: the setup, the checks, and the boundaries between the packages.
- `CONTEXT.md`: the binding vocabulary. Use its terms and avoid the ones it lists under _Avoid_.
- `docs/idr/`: the rules of how the factory is built today, by subject.
- `docs/adr/`: the decisions and their reasons, as a dated log.
- `docs/github.md`: tickets, the project board and its workflow.
- `packages/docs/`: the documentation site.
