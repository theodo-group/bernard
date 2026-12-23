# 03 - Docs: the attempt object and its number

Graph: `docs-demo`
Depends on: 01-attempt-number-in-history, 02-attempt-class-in-runners

## Goal

State what tickets 01 and 02 settle where the docs already say it.

## Scope

- `docs/glossary/pipeline.md`, entry **Attempt**: the runner holds it as an object while it runs, and its number is the next one of the history, chosen by the orchestrator. One sentence on each meaning of the word that exists in the code (the runner's `Attempt`, `SupervisedAttempt` the process, `StepAttempt` the line of the history) if the entry does not separate them.
- `docs/idr/steps-and-endings.md`: one rule: the number of an attempt comes from `nextAttempt` and `currentAttempt` of `step/history.ts` only, and the runner never computes it.
- Run `git grep -n "runAgent\|runCommand\|agent-step\|command-step\|attemptsOf"` over `docs/`, `README.md`, `CONTEXT.md`, `CONTRIBUTING.md` and `demo/` and fix every name that changed.
- No ADR; no demo change: an internal refactor that shows nothing new, and the existing `pnpm demo:replay` already exercises both runners.

## Acceptance criteria

- The glossary entry and the IDR rule exist and name the functions and classes as they are in the code (`git grep` of each name finds it).
- No doc names `runAgent`, `runCommand`, `agent-step.ts` or `command-step.ts`.
- The docs site builds and its checks of the repo (`CONTRIBUTING.md`) pass.
- Existing behaviour kept: no other page of the docs changes.

## Leaves out

Any source or test change, an ADR, a demo script.
