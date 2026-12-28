# Contract: the `feature` property of a pipeline

Depends on: none

## Goal
A pipeline says whether `bernard run` needs a feature from the caller: `feature: 'required' | 'generated'`, `required` by default. The core's `maintenance` and `optimise` are `generated`.

## Scope
- `packages/contracts/src/pipeline.ts` (`PipelineFields`: `feature: z.enum(['required', 'generated']).default('required')`, on the definition and on the recorded pipeline).
- `packages/contracts/src/pipeline-input.ts` (`PipelineInput`, with a JSDoc: it is exposed by `@theodo/bernard/config`).
- `packages/contracts/src/core-pipelines.ts` (`feature: 'generated'` on `maintenance` and `optimise`).
- Contract tests in `packages/contracts/test/`, and any snapshot or fixture that lists the core pipelines' fields (found with `git grep corePipelines`).

## Acceptance criteria
- A pipeline definition without `feature` parses with `feature: 'required'`.
- A pipeline definition with `feature: 'generated'` parses; `feature: 'other'` is refused.
- A recorded pipeline written before the field existed still parses, as `required` (ADR-0075).
- `corePipelines.maintenance` and `corePipelines.optimise` are `generated`; every other core pipeline is `required`.
- `PipelineInput` accepts `feature` and its JSDoc describes both values.
- Existing contract tests, the config tests and the typecheck stay green.

## Leaves out
The name function, the CLI and viewer behaviour, docs and demo (tickets 2 to 4).
