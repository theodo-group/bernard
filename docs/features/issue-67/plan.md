# Plan: who started a run, and filtering by it in the viewer (issue #67)

## Approach

A run's identity gains `startedBy`. The CLI resolves it with `authorOf` on the machine where the person typed the command, hands it to the run session as a forwarded variable, and `open` writes it. Telemetry carries it in `RunSummary` and gathers the names per feature. The viewer is handed the name of its own user by `bernard view`, shows the names and filters on them.

## Decisions

- **Name**: `startedBy` everywhere in code, never `owner` (CONTEXT: an owner is a feature or ticket).
- **Contract**: `RunIdentitySchema.startedBy: z.string().min(1).optional()` (past `run.json` stay readable, ADR-0075). `identityOfRunStart` (v0.1.x traces) leaves it out. New runs always write it: `open` takes it as a required value, so the types force it.
- **Hand-over**: a forwarded variable `BERNARD_STARTED_BY` (name exported from `packages/cli/src/author.ts`). Rule: the command typed by a person resolves `authorOf(root, process.env)` and forwards it in `RunStart.forwarded`; the run session, which runs `bernard run`/`resume` inside the host (a Coder workspace with another git identity), reads `env.BERNARD_STARTED_BY` first. In `open`, `startedBy = env.BERNARD_STARTED_BY || await authorOf(root, env)`: `block` runs where it is typed, so it falls to `authorOf`. A run session started by hand with no variable (the hidden in-session entry) also falls to `authorOf`.
  - `packages/cli/src/commands/feature.ts` `runInSession`: resolve `authorOf(options.cwd root, process.env)` before `startRunSession`, add `BERNARD_STARTED_BY` to `forwarded` (after the credentials, before the user's `--forward`, which stays last; a user `--forward BERNARD_STARTED_BY` is refused by usage so the name cannot be spoofed by accident: decided, small check in `forwardedOf`).
  - `packages/cli/src/viewer/actions.ts` `spawn`: forwarded gets `BERNARD_STARTED_BY` = the viewer user, resolved once by `bernard view` (a click is the viewer user's action).
  - `packages/cli/src/session.ts` `open`: add `startedBy` to the identity.
  - A resume says who resumed: resume goes through the same two paths, so the name is the resumer's.
- **Telemetry**: `RunSummary.startedBy?: string | undefined` (`runs/summary.ts`), filled in `run-list.ts` from `activity.startedBy`. Distinct names go in `FeatureSummary.startedBy: string[]`, computed in `features.ts` `featureSummaries` over **all** the feature's runs (`runsOfFeature`, every chain), ordered by `startedAt` ascending, deduplicated: first to run it first. A run without the name contributes nothing (listed as unknown).
- **Viewer user**: `bernard view` (`packages/cli/src/view.ts`) resolves `authorOf(root, env)` and passes `user` to `serveViewer`; the server returns it in `/api/factory` (`Factory.user?`, `shared/api.ts`; `factoryQuery` already exists). The viewer never imports the CLI (ADR-0031). `pnpm dev:viewer` and the screenshot fixture server pass no user: `Mes runs` is hidden, the select stays.
- **Filter state**: in the home route's search params (TanStack Router, `validateSearch`): `mine?: true`, `by?: string`. Default `Tous`, no select value. Pure function `filterFeatures(features, { mine, by, user })` in a new `packages/viewer/src/feature-filter.ts` (unit tested): `mine` keeps features whose `startedBy` includes `user`; `by` keeps those that include that name; both apply together. Applied to the live and the recent lists, then `.slice(0, 10)` on the recent one, after the filter.
- **Select options**: the distinct names found in all runs (`features.flatMap(startedBy)`), sorted. A run with no `startedBy` appears under `Tous` only; no "unknown" option.
- **Empty filter**: when `runs.length > 0` but the filter keeps nothing, show a "Aucun run pour ce filtre" message in place of the sections; the "Aucun run" page stays for no runs at all.
- **Home rows**: each feature (live and recent, `components/home.tsx`) shows its names, comma-separated in order. A feature with no name shows `inconnu`.
- **Feature page**: `RunSelect` in `routes/features.$feature.tsx` shows `run.startedBy ?? 'inconnu'` in each item.
- Out of scope as the ticket says: project page, emails/logins.

## Files

- `packages/contracts/src/run-identity.ts` (+ test)
- `packages/cli/src/author.ts`, `session.ts`, `commands/feature.ts`, `viewer/actions.ts`, `view.ts`, `block.ts`/`resume.ts`/`run/run.ts` only if `open` callers need the option
- `packages/telemetry/src/runs/summary.ts`, `run-list.ts`, `features.ts`
- `packages/viewer/server/serve.ts`, `api.ts`, `shared/api.ts`; `src/feature-filter.ts`, `routes/index.tsx`, `components/home.tsx`, `routes/features.$feature.tsx`
- Fixtures: `packages/telemetry/src/spans/fixtures.ts` / `packages/viewer/screenshots/fixture-server.ts` if they build identities.
- Docs: `docs/glossary/pipeline.md` (_Run identity_: add the name), `docs/observability.md`, `packages/viewer/README.md`, `demo/README.md` (_What it shows_). An IDR in `docs/idr/` if one covers the run identity or the viewer's server inputs; no new ADR (no reversal of an accepted one).
- Demo: runs of two people in what the demo's viewer shows: `demo/scripts/` gets a script (or a step of `pnpm demo:replay`) that, after the replay, writes a second run of the feature with a different `startedBy` in the demo's runs folder, so `pnpm demo:viewer` lists two names; listed in _What it shows_.

## Acceptance criteria and checks

| Criterion | Check |
| --- | --- |
| `run.json` holds `startedBy`, falling back `USER` then `unknown` | cli `author.test.ts`/session test: git name, then `USER`, then `unknown`; contract test of the schema |
| The person's, never the workspace's | integration test on the fake Coder host: workspace git identity `workspace-bot`, launcher `Alice`: the run's `run.json` says `Alice`; a resume by `Bob` says `Bob` |
| Home shows everyone who ran it, first first | `features.test.ts`: feature run by A then B (also in an older chain) gives `['A','B']` |
| Toggle and select filter live and recent; limit after filter; mine = ran at least once | `feature-filter.test.ts`: A first, B last, filter mine=B keeps it; 12 recent, 11 of them B's: 10 shown; live filtered too |
| Nothing matches says so, not "Aucun run" | viewer component/route test (or `feature-filter` returns empty plus a test of the home branch) |
| Feature page shows names in the run selector | test of the item label helper; screenshot fixture |
| Past runs readable, under `Tous` only | telemetry test: `run.json` with no `startedBy` is listed with `startedBy` undefined; filter tests exclude it from `mine` and `by` |
| No viewer user: toggle hidden, select stays | filter/component test with `user` undefined; `dev:viewer` passes none |
| Docs and demo | demo script run (no Coder, no token), docs updated; run `pnpm check` (lint, typecheck, tests) before the PR |
