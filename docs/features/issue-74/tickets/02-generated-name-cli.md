# CLI: name the feature of a `generated` pipeline

Depends on: 01-feature-property

## Goal
`bernard run --pipeline maintenance` and `--pipeline optimise` start with no feature argument, with or without a TTY, under `<pipeline>-<YYYY-MM-DD>` (UTC date), printed by `bernard run`. A second run the same day takes the first free name: `-2`, `-3`.

## Scope
- `packages/cli/src/feature-name.ts` (new): `generatedFeature(pipeline, { now, taken })`, parsed as `FeatureName`.
- `packages/cli/src/records.ts`: `featureTaken(records, feature)` (a record, or records of tickets), used by `clearRecords` too.
- `packages/cli/src/commands/feature.ts`: `runFeature` chooses the pipeline first (`pipelineOf`: `--pipeline`, else `defaultPipeline`, else TTY `pickPipeline`, else error naming `--pipeline`), then the feature (`chooseFeature` given the pipeline's `feature` mode). Prints `✓ feature <name>` when generated. `resume` unchanged.
- `packages/cli/src/commands/command-catalogue.ts` (`run`, `TERMINAL`): usage text, and `packages/cli/test/**/usage*` tests.
- Tests under `packages/cli/test/` (unit for the name, integration for the table, in the style of `maintenance.int.test.ts`).

## Acceptance criteria
Each row of the table is a test:
- `run --pipeline maintenance`: starts `maintenance-<date>` with a TTY (nothing asked) and without.
- `run --pipeline feature`: TTY asks for the feature; no TTY is a usage error "needs a feature".
- `run`, no `defaultPipeline`: TTY asks the pipeline, then the feature if `required`; no TTY is an error naming `--pipeline`.
- `run`, with `defaultPipeline`: takes it, then asks if `required`; no TTY takes it and is a usage error if `required`, starts if `generated`.
Others:
- `generatedFeature` gives `<pipeline>-<UTC date>`, also for a time near midnight UTC under a non-UTC `TZ`.
- A second and a third run the same day get `-2` and `-3`, and the first run's records are unchanged.
- A name taken only by records of tickets bumps the suffix.
- A given name on a `generated` pipeline is used as is (`bernard run my-name --pipeline maintenance`, and a tracker key).
- `--fresh` with no feature on a `generated` pipeline is a usage error; on a `required` pipeline with a TTY it still asks for the feature; `--fresh` with a given name restarts it as today.
- `--foreground` and the detached session both receive the generated name as a plain argument.
- `clearRecords` still refuses a feature with a record or with records of tickets.
- Existing `run` and `resume` tests (given names, `maintenance.int.test.ts`) stay green.

## Leaves out
The viewer (ticket 3), the demo and docs (ticket 4), `maintenance.yml` and its starter (they keep giving a name), any other pipeline input (#125).
