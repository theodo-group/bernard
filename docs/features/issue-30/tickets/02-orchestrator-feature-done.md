# Orchestrator: DONE ends the feature without delivery

Depends on: 01-contract-upstream-done
Graph: ticket

## Goal

The feature machine goes straight to its `done` state when an upstream step routes to `DONE`: no tracking, no delivering, no `downstream`.

## Scope

- `packages/orchestrator/src/feature.ts`: the upstream `route` maps `DONE` to `done` (as `downstreamRoute`), `DELIVER` to `tracking`; build `tracking`, `delivering` and the downstream states only when `deliversTickets(pipeline)`; the upstream's `graphStates` take the options needed by `merge` / `ready-for-review` / `report` calls in the feature's context (`onMerge`, `recordMerge`, `land`, `publish` need no ticket).
- `packages/orchestrator/src/describe.ts` (and `mermaid`): describe a graph that ends on `DONE`: the feature ends on its ending when there is no `tickets` step; omit the `DELIVER` sentence and the Downstream section.
- `packages/orchestrator/src/status.ts`: a feature at `done` with no ticket reads done.
- Tests: `packages/orchestrator/test/feature-run.test.ts`, `status.test.ts`, `mermaid.test.ts`, `describe` tests.

## Acceptance criteria

- Upstream `audit` → gate `audit-review` → `report` → `DONE`: the run ends in `done`, no ticket actor, no tracking, no downstream step run, branch left unmerged.
- Same with an upstream ending on `ready-for-review` (the pull request of the feature is opened with fakes) and on `merge`.
- A scope check with `onPass: 'DONE'` in a graph that has `tickets` ends the feature with no tickets; so does `onExhausted: 'DONE'`.
- `featureView` of such a run has `tickets: []` and reads done; `trackerEvents` gives `done` for the feature's issue.
- `describe` / `bernard pipeline` output for a graph without `tickets` mentions no `DELIVER` and no Downstream section; the diagram is the machine's.
- Existing behaviour kept: a pipeline with `tickets` still goes `tracking` → tickets → `delivering` → `downstream` → `done`; existing feature-run tests pass unchanged.

## Leaves out

CLI, viewer, digest, docs (the regenerated `docs/pipeline.md` belongs to the docs ticket), demo.
