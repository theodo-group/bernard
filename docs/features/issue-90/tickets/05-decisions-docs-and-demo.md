# Docs, glossary, IDRs and the demo of decisions

Graph: `ticket`
Depends on: 01-decisions-contract-and-kept-path, 02-prompts-and-threshold-slot, 03-viewer-decisions-card-and-confirm, 04-decisions-measure

## Goal

The docs, the glossary, the IDRs and a demo case state and show the decisions. This ticket goes through `ticket`, not `docs-demo`, because the demo case ships a check test.

## Scope

- `CONTEXT.md`, `docs/glossary/pipeline.md`, `docs/glossary/work-units.md`: the term **decision** and its three statuses, the policy names, the `decisionThreshold` slot; "open question" under _Avoid_.
- `docs/pipeline.md`, `docs/observability.md` (the measure), `docs/overlay/pipeline.md`, `README.md` and `packages/docs/**` where they name `openQuestions` or open questions: the `decisions` policy, the default `block`, how to set `decide-and-log`, and in the guide of the default ticket graph that every agent step can wait.
- `docs/idr/`, written through the `idr` skill, each rule citing ADR-0081; the ADR itself is not edited.
- `demo/scripts/decisions.sh` (a step returning two decisions under `block` waits; `bernard resume` keeps them all without running the step again; a second step's decision is changed with `--answer` and the step runs again with `answers`), wired into `pnpm demo:replay` if the other scripts are; `demo/scripts/old-records.ts` shows `openQuestions` records readable; a line under _What it shows_ in `demo/README.md`.
- `packages/cli/test/demo/checks/` a check test for the demo case.
- Every file `git grep -il "open question\|openQuestions"` still finds outside accepted ADRs, past fixtures and tests of past reads.

## Acceptance criteria

1. `git grep -i "open question"` finds no active vocabulary outside accepted ADRs, past fixtures, and the glossary's _Avoid_ entry.
2. The docs state the default `block` for every step and show a config setting `decisions: 'decide-and-log'`, with the slot `decisionThreshold` example (docs build and the docs link check pass).
3. The demo case runs: one step confirmed (the step runs once) and one changed (the step runs twice, the second request holding `answers`) (`pnpm test:int packages/cli/test/demo/checks/<the new check>`).
4. `demo/README.md` lists the case under _What it shows_.
5. Existing behaviour kept: the other demo scripts and `pnpm demo:replay` still pass, and `old-records.ts` records stay readable.

## Leaves out

Any source behaviour (01-04), the history of a feature across runs (#25), answering from the forge or tracker (#8).
