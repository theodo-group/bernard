# 06 - Docs: the workspace limit and the queue

Graph: `docs-demo`
Depends on: 01-workspace-slots, 02-queued-launch, 03-queued-state, 04-viewer-queued, 05-demo-queue

## Goal

Document the setting, the queue and the accepted race where the docs already say such things.

## Scope

- `docs/overlay/runner.md`: section "Limit the workspaces that run at once": the measured table, how to choose a value (8 GB Docker holds about 3 busy tickets, so `maxWorkspaces: 4`), the Coder race, `factory.local.ts` not reaching a Coder-hosted run.
- `docs/glossary/pipeline.md` and `CONTEXT.md`: **Workspace limit**, **Slot**, **Ticket reserve**, **Queue**, **Queued**.
- `docs/idr/steps-and-endings.md`: the rules (setting, reserve, states, accepted race).
- Names to fix: `git grep -n "maxWorkspaces\|queued"` over `docs/`, `README.md`, `CONTEXT.md`, `CONTRIBUTING.md`, `demo/`.

## Acceptance criteria

- The runner page, glossary, `CONTEXT.md` and IDR contain the items above, with names as in the code (`git grep` of `maxWorkspaces`, `BERNARD_MAX_WORKSPACES` finds them).
- The docs site builds and the repo checks of `CONTRIBUTING.md` pass.
- Existing behaviour kept: no other page of the docs changes.

## Leaves out

Source, tests, demo scripts, the ADR (already accepted).
