# 01 - The number of an attempt in one place

Graph: `ticket`
Depends on: none

## Goal

The next and the current number of a step's attempts are each computed in one function of `packages/orchestrator/src/step/history.ts`.

## Scope

- `packages/orchestrator/src/step/history.ts`: add `nextAttempt(context, step)` (attempts of the step for the context's ticket, plus 1) and `currentAttempt(context, step)` (that count, 0 when none); `attemptsOf` becomes private to the file; `withAttempt`, `withCrash`, `failuresOf` and `retryFailureOf` use them.
- `packages/orchestrator/src/step/request.ts`, `packages/orchestrator/src/lane-implementations.ts` (`nextAttempt` where it added 1, `currentAttempt` where it read the count), `packages/orchestrator/src/status.ts` (`nextAttempt`, which makes it ticket-aware), `packages/orchestrator/src/stopped-feature.ts` (`currentAttempt(snapshot.context, step)` replaces `request.attempt - 1`).
- Tests in `packages/orchestrator/test/**`.
- Run `git grep attemptsOf` first: the mongodb `attemptsOf` in `packages/cli/src/adapters/mongodb/records.ts` is an unrelated local function and stays.

## Acceptance criteria

- `nextAttempt` returns 1 for a step with no attempt, and n + 1 after n recorded attempts (unit test).
- `currentAttempt` returns 0 with none, and n after n (unit test).
- Two tickets that record the same step id count apart in both functions (unit test).
- `status.ts` shows the number the orchestrator will use for a step recorded by two tickets (test).
- `stopped-feature.ts` gives the parked attempt the same number as before for a stopped feature (existing test passes).
- `git grep -n "attemptsOf\|attempt - 1\|history.filter" packages/orchestrator/src` shows only `history.ts`.
- Request numbers, history, records and snapshots are unchanged: the orchestrator's existing tests pass without edit.

## Leaves out

The runner's `Attempt` class, the docs.
