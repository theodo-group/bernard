# Demo and docs for the generated feature name

Depends on: 01-feature-property, 02-generated-name-cli, 03-viewer-generated-feature

## Goal
The demo shows the suffix and the disabled viewer field; the recipes and the docs run `bernard run --pipeline maintenance` and `bernard run --pipeline optimise`.

## Scope
- `demo/scripts/maintenance.ts` (and `maintenance.sh` if it needs it): `pnpm demo:maintenance` runs the pipeline twice the same day without naming the feature, asserts `maintenance-<date>` then `maintenance-<date>-2` and the first run's records untouched; keeps the next-day part.
- `demo/scripts/optimise.sh` (comment line 9 and the command: `bernard run --pipeline optimise`).
- `demo/scripts/viewer.sh`: the viewer's demo shows the disabled Feature field on `maintenance`.
- `demo/README.md`: both listed under what the demo shows.
- `docs/recipes/maintenance.md` (command without a name; drop "a second run the same day is refused", say the second gets `-2`; `resume` uses the name `bernard run` prints), `docs/recipes/operate.md` (line 204), `docs/overlay/pipeline.md` (the `feature` property), `docs/glossary/pipeline.md` (a **Generated feature name** term), `CONTEXT.md` (the term), `docs/idr/` where it states run/CLI rules, `docs/getting-started.md` and `docs/github.md` if they show `bernard run` for these pipelines, `packages/docs/**` if it lists pipeline fields.

## Acceptance criteria
- `pnpm demo:maintenance` passes, and fails if the second run's name lacks the `-2` suffix.
- The viewer demo asserts the Feature field is disabled with `maintenance` picked.
- `git grep -E "bernard run (maintenance|optimise)-"` finds nothing outside `docs/adr` and `docs/features`.
- `docs/recipes/maintenance.md` no longer says a second run the same day is refused.
- `demo/README.md` lists the two demo behaviours.
- The docs lint and `pnpm check` stay green.

## Leaves out
`.github/workflows/maintenance.yml` and its starter (they keep giving a name), source and tests of other tickets.
