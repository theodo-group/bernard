# Document and demo the stopped workspace

Graph: `docs-demo`
Depends on: 01

## Goal

Say when a workspace is stopped and what answering a gate costs, and show it in the demo.

## Scope

- `docs/overlay/coder.md` ("When a workspace is created, stopped and deleted") and `docs/overlay/runner.md` ("Where a run goes on": the answer waits for the workspace to start, 22 to 114 s measured).
- `docs/idr/steps-and-endings.md`, written with the `idr` skill, citing ADR-0081.
- `CONTEXT.md` if a term is needed; any other doc `git grep` finds saying an undone run keeps its workspaces running (README, docs guides).
- `demo/scripts/**` (the `--gates` stall of `pnpm demo:replay`) shows `<feature>-plan` stopped, then started by the resume; `demo/README.md` lists it under _What it shows_.
- `docs/adr/` is outside this graph: ADR-0081 is already written.

## Acceptance criteria

1. `docs/overlay/coder.md` and `docs/overlay/runner.md` state that a run ending undone stops, never deletes, its workspaces, that `bernard resume` and a viewer answer start them again, and the restart cost.
2. The IDR cites ADR-0081 and states the order `run.end`, archive, exit, stop, the lock guard and the accepted race.
3. `demo/README.md` lists the stopped-then-restarted workspace under _What it shows_.
4. `pnpm demo:replay --gates` prints the stopped state after the stall and the start at the resume; the demo scripts' own checks pass.
5. The docs build and link checks pass; the local runner and `done` behaviour descriptions are unchanged.

## Leaves out

- Any source or test change.
