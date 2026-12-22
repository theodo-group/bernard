# Docs and demo of `startedBy`

Graph: `ticket`.
Depends on: 01-started-by-in-run-identity, 02-viewer-filter-by-started-by.

## Goal

Document the name of a run's starter and show runs of two people in the demo's viewer.

## Scope

- `docs/glossary/pipeline.md` _Run identity_, `docs/observability.md`, `packages/viewer/README.md`: the name, its fallback (`USER`, then `unknown`), the hand-over, the filter and the missing viewer user.
- `docs/idr/`: updated through the `idr` skill if a subject covers the run identity or the viewer's server inputs. No new ADR.
- `demo/scripts/` (executable, no Coder, no token): a script, or a step of `pnpm demo:replay`, that after the replay writes a second run of the feature with another `startedBy` in the demo's runs folder, so `pnpm demo:viewer` lists two names; failing by itself when the two names are not both read back. `package.json` script if a new one.
- `demo/README.md`: an entry under _What it shows_.
- Every mention `git grep` finds of the run identity's fields in `README.md`, `CONTEXT.md`, `packages/docs/`.

## Acceptance criteria

1. The demo script exits 0 and exits non-zero when one name is missing (checked against a broken copy).
2. `demo/README.md` lists it under _What it shows_, and every demo script is still listed.
3. The three docs name `startedBy`, its fallback, and that a past run without it is shown as unknown under `Tous` only.
4. `pnpm check:docs`, `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; the other demo scripts still pass.

## Out of scope

Code of the contract, CLI, telemetry and viewer.
