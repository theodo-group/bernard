# 02 - An `Attempt` object holds the context of an attempt while it runs

Graph: `ticket`
Depends on: none

## Goal

An `Attempt` class, created when an attempt starts, accumulates its context until it ends. `AgentAttempt` and `CommandAttempt` extend it. `runAgent`, `runCommand` and their two `crash` closures are gone.

## Scope

Delivered as one commit each, in this order, each compiling and green:

1. `packages/cli/src/runners/attempt.ts`: the abstract `Attempt`, built from the helpers of `packages/cli/src/runners/step-run.ts`. It holds the request, its id, where it runs, its supervised process, when it began, the usage and model reported so far, the exit code and the measured usage. It owns begin, follow, measure, write the handoff, crash, end, and the shared `run()` sequence. `stoppedOnFailure` stays in `step-run.ts`.
2. `packages/cli/src/runners/command-attempt.ts` (absorbs `command-step.ts`): what it launches, how it reads a line, how it reads the outcome.
3. `packages/cli/src/runners/agent-attempt.ts` (absorbs `agent-step.ts`): the same for the agent.
4. `packages/cli/src/runners/git/steps.ts`: `gitSteps` creates an `AgentAttempt` or a `CommandAttempt` for a step it runs or rejoins, from its step folder on a rejoin.
5. Names: keep `Attempt` (runner), `SupervisedAttempt` and `StepAttempt`; the viewer's `Attempt` is not renamed.

Tests under `packages/cli/test/**` only if a moved helper's own test must follow it. Run `git grep "runAgent\|runCommand\|step-run\|agent-step\|command-step"` and update every file naming them.

## Acceptance criteria

- `git grep -n "runAgent\|runCommand" packages` finds no function of the runner (the mongodb `db.runCommand` call in the demo is unrelated).
- The runners' existing tests (`runner.test.ts`, `step-run.test.ts`, `tickets-handoff.test.ts`, `left-on-fatal.test.ts`) pass without edit, under the `none` and the `tmux` supervisors.
- A rejoined attempt still ends with the same outcome and records (existing rejoin test).
- The trace events, records, handoffs and crash, handoff-failure and interruption messages are unchanged.
- A command attempt and an agent attempt keep the handoff-failure difference: the agent's ends with a `step.end` error without dropping the folder, the command's goes through `crash`.
- `Attempt` is exported by no package contract; `packages/contracts`, the history and the records do not import it; a replayed attempt creates none.
- The class does not choose its number: it takes `request.attempt`, and `git grep nextAttempt packages/cli` is empty.

## Leaves out

The numbering functions of ticket 01, the glossary and the IDR (ticket 03), any change to the history, records or snapshots.
