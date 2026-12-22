# CLI, viewer, tracker and digest: a feature done with no tickets

Depends on: 01-contract-upstream-done, 02-orchestrator-feature-done
Graph: ticket

## Goal

A feature done with no tickets shows as done, not stuck before its delivery, everywhere it is read.

## Scope

- `packages/cli/src/status.ts` (around line 102): done with `tickets: []` reads DONE; fix any `tickets.every` reading an empty list as not started.
- `packages/cli/src/trackers/mirror.ts` and `mirror.test.ts`.
- `packages/cli/src/digest.ts` (`digestOver`, `history.tickets`) and `digest.test.ts`.
- Viewer: `viewer/src/components/pipeline.tsx`, `feature-lane.tsx`, `viewer/src/run/derive.ts` (grep the viewer for where the `tickets` step is listed, including any `run-steps`), draw no `tickets` step and no `DELIVER` label when `!deliversTickets(pipeline)`; the lane ends on its ending.
- `viewer/src/run/notify.ts` (`toastRunEnd`): "Feature terminée" / "Aucun ticket à livrer." when the run had no ticket; "Feature livrée" unchanged otherwise; the run's tickets are passed in.
- Tests: cli `status.test.ts`, `mirror.test.ts`, `digest.test.ts`, viewer `derive.test.ts` and the `notify` test.

## Acceptance criteria

- `bernard status` prints DONE for a view in `done` with `tickets: []`.
- The tracker mirror moves the feature's issue to its mapped done status for such a view.
- The digest counts a record of a run with no ticket as ended, not stuck.
- `derive` of a pipeline without `tickets` yields no `tickets` step and no `DELIVER`; with `tickets` it is unchanged.
- The toast of a done run with no ticket reads as an ending with no tickets; with tickets it still reads "Feature livrée".
- Existing behaviour kept: status, mirror, digest and viewer tests for features with tickets pass unchanged.

## Leaves out

Contracts, orchestrator, docs, ADR, demo.
