# CLI action and `GET /api/tracker-issues`

Goal: the viewer server serves the open issues of the tracker minus those a feature already tracks.

Depends on: 01-tracker-open-port-and-adapters

## Scope
- `packages/cli/src/trackers/tracker.ts`: export `keysOfOtherFeatures`, its `feature` optional.
- `packages/cli/src/viewer/` (new `tracker-issues.ts`, `viewerActions` wiring) and its tests in `packages/cli/test/`.
- `packages/viewer/shared/actions.ts`: `Actions.trackerIssues?`, `Actions.tracker: boolean` in the `pipelines` payload of `GET /api/actions`; `OpenIssues` type re-exported.
- `packages/viewer/server/api.ts`: `GET /api/tracker-issues`; tests in `packages/viewer/test/server/`.
- `packages/viewer/dev/simulated-actions.ts` and `packages/viewer/screenshots/fixture-server.ts` only if typecheck needs it.

## Acceptance criteria
1. The action builds the tracker with `createTracker`, calls `open()`, and leaves out keys held by a feature's own record and by a ticket's record (fake records).
2. An unreadable record is skipped with a warning, the list still returned.
3. `checkStatuses()` is never called; `partial` is kept as the adapter set it.
4. Without `config.adapters.tracker` the action is absent and `tracker` is false.
5. A tracker construction error (missing variable) or `open()` error is logged with its detail through the terminal `warn` and surfaces as a thrown plain error; `bernard view` still starts.
6. API: 200 with the list; 404 when the action is absent; 502 with the fixed body `{ error: 'tracker unavailable' }` that does not contain the error message.
7. `launch` behaviour of `keysOfOtherFeatures` (excluding the given feature) keeps its tests passing; `simulated-actions` tests unchanged.

## Leaves out
The card, the stubs, docs.
