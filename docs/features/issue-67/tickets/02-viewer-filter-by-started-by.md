# The viewer shows and filters runs by who started them

Graph: `ticket`.
Depends on: 01-started-by-in-run-identity.

## Goal

The home page shows who ran each feature and filters on it with a `Mes runs | Tous` toggle and a `Lancé par` select; a feature's page shows the name in its run selector.

## Scope

- `packages/cli/src/view.ts`: resolve `authorOf(root, env)` and pass `user` to `serveViewer`, and to the actions of ticket 01.
- `packages/viewer/server/serve.ts`, `api.ts`, `shared/api.ts`: `Factory.user?` returned by `/api/factory`. The viewer never imports the CLI (ADR-0031). `pnpm dev:viewer` and `packages/viewer/screenshots/fixture-server.ts` pass no user.
- `packages/viewer/src/feature-filter.ts` (new, + unit test): `filterFeatures(features, { mine, by, user })`; `mine` keeps features whose `startedBy` includes `user`; `by` keeps those including that name; both together apply both.
- `packages/viewer/src/routes/index.tsx`: search params `mine?: true`, `by?: string` (`validateSearch`); filter live and recent, then `.slice(0, 10)` on the recent list; select options are the sorted distinct names of all features.
- `packages/viewer/src/components/home.tsx`: names comma-separated on each live and recent row, `inconnu` when none; the toggle (`Tous` default, hidden without a user) and the `Lancé par` select; "Aucun run pour ce filtre" when runs exist but the filter keeps nothing; the "Aucun run" page only for no run at all.
- `packages/viewer/src/routes/features.$feature.tsx`: `RunSelect` items show `run.startedBy ?? 'inconnu'`, through a small label helper.
- Every other file `git grep` finds using `Factory` or `FeatureSummary` in the viewer, with tests.

## Acceptance criteria

1. A feature run by A first and B last is kept by `mine` with user B, and by `by: A`.
2. With 12 recent features, 11 of them B's, `mine` as B shows 10; live features are filtered too.
3. A feature without `startedBy` is kept under `Tous` only: dropped by `mine` and by `by`.
4. A filter keeping nothing renders the no-match message, not the "Aucun run" page; with no run at all, "Aucun run" still shows.
5. Without `user`, the toggle is not rendered and the select is.
6. The select lists the distinct names, sorted, with no "unknown" option.
7. The run selector label shows the name, or `inconnu`.
8. `/api/factory` returns `user` when the server is given one and omits it otherwise; the existing home, feature page and server tests keep passing.

## Out of scope

Contract and CLI hand-over (ticket 01), docs and demo (ticket 03), the project page.
