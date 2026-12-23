# Viewer: launch a `generated` pipeline without a feature

Depends on: 01-feature-property, 02-generated-name-cli

## Goal
In "Nouveau run", Pipeline comes first, then Feature. On a `generated` pipeline Feature and "Repartir de zéro" stay in place but are disabled, Feature shows that the name is generated, and "Lancer" is enabled. The server names the feature with `generatedFeature` before the launch begins.

## Scope
- `packages/viewer/shared/actions.ts`: `Pipelines` gains `generated: string[]`; `RunRequestSchema.feature` optional.
- `packages/cli/src/viewer/actions.ts`: the payload's `pipelines.generated`; `run` with no feature requires a `generated` pipeline (request's, else `defaultPipeline`), else refused ("feature needed"); a `fresh` request without a feature is refused; otherwise names it via `generatedFeature` before `start`.
- `packages/viewer/src/components/new-run-card.tsx`, `packages/viewer/src/run/launch.tsx`, and the viewer's tests (`packages/viewer/test/new-run-card.int.test.ts`) and CLI viewer-actions tests, plus any fixture of the actions payload (`git grep` `defaultPipeline` in `packages/viewer`).

## Acceptance criteria
- In the form, Pipeline precedes Feature in the DOM order.
- With a `generated` pipeline picked: Feature and "Repartir de zéro" are disabled, "Lancer" is enabled, no field is added or removed, the Feature placeholder says the name is generated; launching sends no `feature`.
- With a `required` pipeline picked: Feature is required and enabled, "Lancer" stays disabled until it is filled, behaviour as before (text and tracker combobox).
- Switching from `generated` back to `required` re-enables the fields; fresh is reset.
- Server: a run request with no feature on a `required` pipeline is refused; on a `generated` pipeline it starts under `<pipeline>-<date>`, then `-2` for a second one; a client claiming a pipeline is generated is not trusted (the server reads the config).
- The launch list shows the generated name once the server has started it.
- A request with a given feature on any pipeline behaves as before; existing viewer and actions tests stay green.

## Leaves out
The demo and docs (ticket 4), the CLI flow (ticket 2).
