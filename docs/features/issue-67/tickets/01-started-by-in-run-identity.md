# A run knows who started it

Graph: `ticket`.
Depends on: none.

## Goal

`run.json` holds `startedBy`, the name of the person who typed `bernard run`, `resume` or `block`, or clicked in the viewer, and telemetry carries it per run and per feature.

## Scope

- `packages/contracts/src/run-identity.ts` (+ test): `startedBy: z.string().min(1).optional()` in `RunIdentitySchema`. `identityOfRunStart` leaves it out.
- `packages/cli/src/author.ts`: export the forwarded variable name `BERNARD_STARTED_BY`.
- `packages/cli/src/session.ts` `open`: takes `startedBy` as a required value and writes it; `startedBy = env.BERNARD_STARTED_BY || await authorOf(root, env)`. Callers (`block.ts`, `resume.ts`, `run/run.ts`) only as `open` requires.
- `packages/cli/src/commands/feature.ts` `runInSession`: resolve `authorOf` on the typing machine before `startRunSession`, add `BERNARD_STARTED_BY` to `RunStart.forwarded` (after the credentials, before the user's `--forward`); `forwardedOf` refuses a user `--forward BERNARD_STARTED_BY` as a usage error.
- `packages/cli/src/viewer/actions.ts` `spawn`: forwards `BERNARD_STARTED_BY` with the viewer's user name, received as an input resolved once by the caller (wired in ticket 02).
- `packages/telemetry/src/runs/summary.ts`, `run-list.ts`: `RunSummary.startedBy?: string | undefined`.
- `packages/telemetry/src/runs/features.ts`: `FeatureSummary.startedBy: string[]` over all the feature's runs (every chain), ordered by `startedAt` ascending, deduplicated.
- Fixtures building identities (`packages/telemetry/src/spans/fixtures.ts` and the like) and the tests of these files.
- Every other file `git grep` finds building a `RunIdentity` or `RunSummary`.

## Acceptance criteria

1. The schema accepts a `run.json` with and without `startedBy` and rejects an empty string.
2. `open` writes the git `user.name`, else `USER`, else `unknown` (as `authorOf` does) when `BERNARD_STARTED_BY` is unset; a set variable wins.
3. On the fake Coder host whose workspace has git identity `workspace-bot`, a run launched by `Alice` has `startedBy: Alice` in `run.json`; a resume by `Bob` writes `Bob`.
4. `--forward BERNARD_STARTED_BY=x` is refused as a usage error.
5. A past `run.json` without `startedBy` is still listed, with `RunSummary.startedBy` undefined.
6. `featureSummaries` gives `['A','B']` for a feature run by A then B, including when A's run is in an older chain; a run without the name contributes nothing.
7. Existing behaviour kept: `authorOf` tests, allowance author, and the existing run list and feature summary tests pass unchanged.

## Out of scope

The viewer (ticket 02), docs and demo (ticket 03), the project page, emails and forge logins. Never call it `owner`.
