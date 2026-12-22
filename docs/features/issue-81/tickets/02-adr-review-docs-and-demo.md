# Document and list the ADR review detour

Graph: `docs-demo`.
Depends on: 01-adr-review-detour.

## Goal

Explain how an ADR is accepted in a run, and the gate that sends feedback back to an agent step, and list the demo of ticket 01.

## Scope

- `CONTRIBUTING.md` (_How a change lands_): the ADR bullet says only `plan` writes an ADR as `Proposed`, and in a run the `adr-review` gate accepts it (approve → `accept-adrs`; a change request sends the feedback to `plan`; or rework by hand on the feature branch, push, then approve). The IDR bullet says IDRs are written with the code or after it, by the `docs-demo` graph.
- `docs/recipes/graphs.md`: a recipe for the ADR detour (`proposed-adrs`, `adr-review`, `adr-sync`, `accept-adrs`) and for a gate whose `onChanges` goes to an agent step, with the `maxFailures` note (each trip to the gate counts as a failure of `proposed-adrs`) and the `plan-review` one-liner. The text on restricting what a step may write is updated where it cites `docs/**` for these steps.
- `demo/README.md`: an entry under _What it shows_ for `pnpm demo:adr-review`.
- `docs/glossary/pipeline.md`: a line on a gate's `onChanges` to an agent step, only if the entry of the gate lacks it. `packages/docs/`, `README.md`, `CONTEXT.md`: every mention `git grep` finds of how an ADR is accepted.
- `docs/idr/`: updated through the `idr` skill if an IDR of the upstream or ADR flow exists. No file of `docs/adr/` is written.

## Acceptance criteria

1. `CONTRIBUTING.md` states that only `plan` writes an ADR, that the `adr-review` gate accepts it in a run, and the three ways to answer it (approve, request changes, rework by hand).
2. `docs/recipes/graphs.md` holds the recipe with the four steps, `maxFailures` and `onChanges` to an agent step, and its config snippet matches `.factory/pipelines.ts` (checked by `pnpm check:docs`).
3. `demo/README.md` lists `pnpm demo:adr-review` under _What it shows_, and every demo script in `demo/scripts/` is still listed.
4. No file under `docs/adr/` changes.
5. `pnpm check:docs`, `pnpm lint`, `pnpm check:sync` pass, and the other demo scripts still pass.

## Out of scope

Any change to source, tests or `.factory/`; the demo script itself (ticket 01).
