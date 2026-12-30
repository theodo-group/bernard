# The config load refuses a ticket graph that ends on `ready-for-review`

Depends on: none

Graph: `ticket`

## Goal

Build the first step of the macro-strategy of ADR-0080: a ticket graph ends on `merge` or `report`, and the graphs the core and the demo ship follow. The plan is `docs/features/issue-103/plan.md`, section 1 and the demo graphs of its last section.

## Scope

- `packages/contracts/src/pipeline/ending.ts` and its test: `endingProblems` takes the endings a kind of graph allows. A ticket graph allows `merge` and `report`; the upstream and the downstream allow the three. `ENDINGS`, `Ending` and `endingOf` keep the three values.
- `packages/contracts/src/pipeline/graph-problems.ts` (and the graph test): pass the kind of graph to the ending check.
- `packages/contracts/src/pipeline/pipeline.ts` and its test: `DEFAULT_GRAPH` goes `code-review → merge`; a `per-ticket` pipeline with no declared `delivery.graphs` is refused (`DeliveryDefinitionSchema` no longer fills `graphs` before the refine looks at the declared input).
- `packages/contracts/src/pipeline/core-pipelines.ts` and its test, `CORE_SEGMENTS`: new segment `ticket-report` (start `report`, exit `reported`, step `report`), expanded as `ticket-report--report`; each `maintenance` ticket graph goes `ready-for-review → report → DONE` (`NOTHING_TO_FIX` of the hygiene graphs still goes straight to the report).
- `packages/contracts/src/pipeline/` namespace check (`stepNamespaceProblems`) and its test: refuse a step id shared by the downstream and a delivery graph, with the hint of `docs/overlay/pipeline.md` about a segment whose step is named `report`.
- `packages/contracts/src/handoffs/handoff.ts` (`dependsOn` description) and `core/prompts/tickets.ts`: drop the rule limiting dependencies to tickets that end on `ready-for-review` and the stacking wording; say that a ticket whose code others need ends on `merge`, and that a dependent of a `report` ticket reads its report, not its code. Update their tests.
- `demo/app/.factory/pipelines.ts` and `demo/app/.factory/prompts/bugfix-tickets.ts`: the `api` graphs of `feature` and `bugfix` go `human-review` (`onPass: 'merge'`, `onChanges: 'implement'`) then `merge` (`merge: { segment: 'merge', exits: { merged: 'DONE' } }`); the stacking comments and the prompt line about `api` tickets that nobody merges go.
- Every file `git grep` finds naming `DEFAULT_GRAPH`, `endingProblems` or a ticket graph ending on `ready-for-review` in `packages/`, `core/` and `fixtures/` (tests and fixtures included), and every project config under `.factory/` of this repo, so that none is refused by the load.

## Acceptance criteria

1. A ticket graph ending on `ready-for-review` is refused at the load with: `"ready-for-review" cannot end a ticket graph: follow it with a gate and "merge", or with "report"` (test).
2. A ticket graph ending on `merge`, and one ending on `report`, load (test).
3. A downstream and an upstream graph that ends the feature still end on any of the three endings (test for each ending of each kind).
4. The default graph ends on `merge` and the default pipeline loads (test).
5. A `per-ticket` pipeline with no `delivery.graphs` is refused with the message of the plan; a `per-ticket` pipeline that declares its graphs loads; a `per-feature` pipeline with none still gets the default graph (tests, in `pipeline.test.ts` and `config.test.ts`).
6. Every graph of the core's `maintenance` ends on `report` through `ticket-report--report`, and the pipeline loads (test over every graph).
7. A step id used by both the downstream and a delivery graph is refused; the former `maintenance` shape (a ticket graph that calls a `report` step) is refused, and the new one passes (tests).
8. The `tickets` prompt and the `dependsOn` description name neither `ready-for-review` nor stacking, and say that a ticket whose code others need ends on `merge` (test on the rendered prompt and the schema description).
9. The demo's `feature` and `bugfix` pipelines load, and their `api` graphs end on `merge` after their gate (test on the demo's config).
10. A recorded pipeline with a ticket graph ended on `ready-for-review` still parses as a record (`RecordedPipeline` is untouched, ADR-0075; test).
11. `pnpm check` passes.

## Leaves out

- Removing `stackOn`, `stackedTooMuch` and `unmerged`, and the `reports` of the request: ticket 2.
- The demo's ticket 5 and its checks, the docs, the glossary and the IDRs: ticket 3.
- Any ADR.
