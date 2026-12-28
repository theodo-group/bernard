# Plan: let a pipeline run without a feature name (issue #74)

No ADR: the ticket settles each decision (property, name, suffix, `--fresh`, viewer). The rules land in the IDR `docs/idr/decisions.md` if it lists run/CLI rules, and in the glossary.

## Approach

### 1. Contract (`packages/contracts`)
- `PipelineFields` in `src/pipeline.ts` gets `feature: z.enum(['required', 'generated']).default('required')`. Both `PipelineDefinitionSchema` and `PipelineSchema` take it, so a pipeline recorded before it existed parses as `required` (ADR-0075: no migration, a resume stays strict on today's schema).
- `PipelineInput` in `src/pipeline-input.ts` documents it with a JSDoc (it is exposed by `@theodo/bernard/config`).
- `src/core-pipelines.ts`: `feature: 'generated'` on `optimise` and `maintenance`.
- Contract tests: default `required`, a `generated` pipeline parses, an unknown value is refused, a record of a pipeline without the field is still read.

### 2. The name (`packages/cli/src/feature-name.ts`, new)
`generatedFeature(pipeline, { now, taken })`:
- base `<pipeline>-<YYYY-MM-DD>` on the UTC date (`now().toISOString().slice(0, 10)`), then `-2`, `-3`… until `taken(name)` is false.
- `taken` = the name has a record (`records.read({ feature })`) or records of tickets (`records.tickets(feature)`), the two cases `clearRecords` refuses (`packages/cli/src/records.ts`). One helper `featureTaken(records, feature)` in `records.ts`, used by `clearRecords` too, so the rules are stated once.
- It never touches the first run's work: it only reads.
- The result is parsed as `FeatureName`.

### 3. CLI (`packages/cli/src/commands/feature.ts`, `command-catalogue.ts`)
`runFeature` reorders: pipeline first, then feature.
- `pipelineOf(cli, command)`: `--pipeline`, else `defaultPipeline`, else (`run`, TTY) `pickPipeline`, else (`run`, no TTY, no default) error "no pipeline is chosen" (a usage error naming `--pipeline`). `resume` has no pipeline (it takes the record's).
- `chooseFeature` receives the resolved pipeline's `feature` mode (read from `loadConfig(.factory).pipelines[name].feature`, `defaultPipeline` resolved as `config.ts` does, no `defaultPipeline` and a single declared pipeline = that one):
  - a given name is used as is, whatever the mode (decision 5);
  - none, mode `generated`: generate it, with or without a TTY, asking nothing; `bernard run` prints `✓ feature <name>` before starting;
  - none, mode `required`: TTY asks; no TTY → `usage('bernard run needs a feature')`.
  - `resume` unchanged (it never generates).
- `--fresh` with no given feature on a `generated` pipeline: usage error ("nothing to restart: `--fresh` needs the feature to restart"). On a `required` pipeline with a TTY it still asks for the feature.
- The name is settled before the run session starts: `args` already passes `feature` as a plain argument, so the session and `--foreground` path get the generated name. Generation reads records through `wiring.createRecordReads`/`createRecords` (as `recordedStatus` does) and respects the project's records adapter.
- Usage text: `run` usage `bernard run [<slug|tracker key>]` stays; its description and `TERMINAL` say a `generated` pipeline names its feature `<pipeline>-<date>` when left out, and the table's rows. Usage tests (`usage.test.ts`) updated.

### 4. Viewer
- `packages/viewer/shared/actions.ts`: `Pipelines` gains `generated: string[]` (names of the pipelines with `feature: 'generated'`); `RunRequestSchema.feature` becomes optional. `ActionsPayload` carries it through.
- `packages/cli/src/viewer/actions.ts`: `pipelines: { names, defaultPipeline, generated }`. `run` with no feature: the pipeline (request's, else `defaultPipeline`) must be `generated`, else a refusal (`why: 'refused'`, "feature needed"); a `fresh` request with no feature is refused likewise; otherwise the server calls `generatedFeature` before `start` begins, so the launch is registered under the generated name. Server request validation is the schema plus this check: the client's flag is never trusted.
- `new-run-card.tsx`: Pipeline is shown first, then Feature. On a `generated` chosen pipeline, Feature (text or tracker combobox) and "Repartir de zéro" stay in place but `isDisabled`; Feature shows a placeholder "généré par Bernard" (nothing typed), fresh is reset to false, no `isRequired`; "Lancer" is enabled. No field appears or disappears. On a `required` pipeline nothing changes. `run()` sends no `feature` when generated; `launch()` in `run/launch.tsx` takes the feature name from the `started` result when none was typed (its `feature` label for the launch list is the pipeline name until then — check `launches.begin` takes the generated name from the server's `started`).
- A `recorded` refusal cannot happen on a generated name (it is free by construction).

### 5. Demo and docs
- `demo/scripts/maintenance.ts` (`pnpm demo:maintenance`): the first day runs `bernard run --pipeline maintenance`, the second run the same day also, with no feature: the demo asserts the first is `maintenance-<date>` and the second `maintenance-<date>-2`, and that the first run's records are untouched. The "next day finds nothing" part is kept via the existing date shifting; the script header is updated. `optimise.sh` runs `bernard run --pipeline optimise`.
- `demo/scripts/viewer.sh` / `pnpm demo:screenshots` demo path: the viewer's demo shows the disabled Feature field on `maintenance` (a screenshot step in the viewer demo script, using the app's config, which declares the core pipelines). `demo/README.md` lists both under _What it shows_: the `maintenance` row mentions the suffix, and the viewer row the disabled field.
- Docs: `docs/recipes/maintenance.md` (run command without name; drop line 114 "a second run the same day is refused", say the second gets `-2`; the resume line keeps `<date>` name which `bernard run` prints), `docs/recipes/operate.md` (`bernard run --pipeline optimise`), `docs/overlay/pipeline.md` (the `feature` property), `docs/glossary/pipeline.md` (a **Generated feature name** term; **Pipeline** mentions it), `docs/getting-started.md`/`docs/github.md` where they show `bernard run` for these pipelines, `packages/docs/` reference if it lists pipeline fields. `.github/workflows/maintenance.yml` and its starter are unchanged (decision 7).
- `CONTEXT.md` binding vocabulary gets the term if the glossary does.

## Decisions I took
1. **No ADR.** The ticket takes the decisions with their reasons; nothing is left that a person would reverse later.
2. **Schema default, not optional-undefined**: `feature` defaults to `'required'` in the schema, so readers need no `?? 'required'` and old records parse.
3. **A given name wins on any pipeline**, including `generated` ones (ticket decision 5). With `--fresh` and a given name it restarts that name, as today.
4. **No `defaultPipeline`, no TTY, no `--pipeline`**: an error naming `--pipeline` (ticket table), not a guess even with one declared pipeline. With a TTY, `pickPipeline` keeps asking even for one pipeline (current behaviour).
5. **Viewer generation is server-side** (same function as the CLI), so the viewer can never name a feature itself and the two cannot diverge.
6. **Unknown `defaultPipeline` mode when a project declares no pipelines**: config validation already forbids it; no code.
7. **`taken` includes ticket records**, so a leftover `--ticket` record of an earlier `maintenance-<date>` also bumps the suffix.

## How each criterion is checked
- `run --pipeline maintenance|optimise` starts without a name, with and without a TTY → CLI integration tests (`packages/cli/test/feature/`, using the fake-claude/forge helpers like `maintenance.int.test.ts`), one per table row: (maintenance, TTY / no TTY), (feature, TTY asks / no TTY usage error), (no default: TTY asks pipeline then feature if required / no TTY error), (default: takes it, asks if required / no TTY usage error if required).
- Generated name: unit test of `generatedFeature` on a fixed UTC clock (also a date near midnight UTC with a local zone set), a given name used as is on a `generated` pipeline (int test), second and third run the same day → `-2`, `-3`, with the first run's records unchanged; a name taken only by ticket records counts.
- `--fresh` without a feature on `generated` → usage error test; on `required` TTY still asks.
- Pipeline recorded before `feature` existed stays readable and resumes → test in `past-records.int.test.ts` / contracts test.
- Viewer: `packages/viewer/test/new-run-card.int.test.ts` on both kinds of pipeline: Pipeline precedes Feature in the form, `generated` pipeline disables Feature and "Repartir de zéro" and enables "Lancer", launches with no feature; `required` pipeline still requires one. Server side: a `viewer actions` int test where a run request with no feature on a `required` pipeline is refused, and on a `generated` one is started under `<pipeline>-<date>`, then `-2`.
- Demo: `pnpm demo:maintenance` fails when the suffix is missing; the viewer demo asserts the disabled field; both in `demo/README.md`.
- Docs: grep that no recipe still runs `bernard run maintenance-<date>` / `optimise-<date>`; `pnpm check` (docs lint, usage tests).

## Tickets (suggested split, in order)
1. Contract: `feature` property, core pipelines, docs of the field.
2. Name function + `featureTaken`, CLI flow, usage text, tests of the table.
3. Viewer: payload, server, form, tests.
4. Demo (`maintenance`, `optimise`, viewer) and docs (recipes, glossary, README).
