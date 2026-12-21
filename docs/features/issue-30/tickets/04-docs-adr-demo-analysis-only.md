# Docs, ADR and demo of an analysis-only pipeline

Depends on: 01-contract-upstream-done, 02-orchestrator-feature-done, 03-cli-viewer-tracker-no-tickets
Graph: ticket

## Goal

Document the upstream `DONE`, record the decision, and show an analysis-only pipeline in the demo.

## Scope

- New ADR in `docs/adr/` (next free number, via the `adr` skill) amending ADR-0071 ("`DONE` is refused for now"; the issue's ADR-0068 is noted) without editing it: reason, the if-and-only-if rule, `DONE` takes the ending check. Then the `idr` skill, if `docs/idr/` exists.
- `docs/overlay/pipeline.md`, `docs/overlay/steps.md` (or the `docs/overlay*` files `git grep` finds), `CONTEXT.md`, `docs/glossary/pipeline.md`, README line on "every pipeline ends in a delivery" if any: upstream `DONE` is an ending of the feature, `tickets` is optional; the example of the issue.
- `packages/docs/diagrams/sources/feature-run.ts:6`: "A feature with tickets ends in one pull request (an upstream that ends the feature has none)"; regenerate the diagram.
- `docs/pipeline.md` regenerated (`bernard pipeline`).
- Demo: an `audit` pipeline in `demo/app/.factory/pipelines.ts` (`audit` → `audit-review` gate → `report` → `DONE`), `demo/scripts/analysis-only.sh` (`pnpm demo:analysis-only` in `package.json`) drawing it with `bernard pipeline --cwd demo/app --pipeline audit`, running the loader test that refuses an upstream with no `tickets` and no `DONE`, and the feature-run tests ending on `report` and `ready-for-review`, with no Coder or token; listed under _What it shows_ in `demo/README.md`.

## Acceptance criteria

- `pnpm demo:analysis-only` exits 0 and its output shows the audit pipeline without `tickets` or Downstream.
- The demo config with the `audit` pipeline loads (`bernard check` / config tests).
- `docs/pipeline.md` equals the output of `bernard pipeline` (the generated-docs check passes).
- The demo script is listed in `demo/README.md`; existing demo scripts and pipelines are unchanged.
- `pnpm check` passes.

## Leaves out

Any source behaviour change (tickets 01–03).
