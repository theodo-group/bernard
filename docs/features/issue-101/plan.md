# Plan: make four integration tests independent of the records push (#101)

## Approach

The driving process commits to its clone of the records, then pushes later (`pushLater`). `recordFile` reads the furthest of that clone and the remote, so a test that then runs a `bernard` command, which reads the remote only, can run ahead of the push. Bernard's behaviour does not change: only tests and test helpers do. No ADR: no decision about how the factory is built, and no IDR changes.

## Changes

1. `packages/cli/test/answers/inbox.int.test.ts`, _refuses a second answer to a gate that no longer waits…_: after the first approval, wait with `run.until` on `project.status()` containing `ticket 01  DONE` instead of `eventLines(...)`. `status` reads the remote, as `resume` does.
2. Same file, _refuses an answer while the driving process has no ticket yet…_: after the plan step starts, also wait until `project.status()` contains `plan #1 in progress`.
3. `packages/cli/test/resume/fresh-ticket.int.test.ts`, _resets one ticket to its base…_: before the final status expectations, wait on `recordCommits(...)` containing `chore(pipeline): record build #2 of ticket 01` and on the status `ticket 01  waiting on a human at review`, both read from the remote. The present wait passes on a record that was already true before the fresh start.
4. `packages/cli/test/helpers/runs/bernard-cli.ts`, `until`: once the process has ended (`ended`), check `done()` one last time before throwing `ended before`. This fixes _sends the parked ticket back…_, where the run pushes and ends during the check. No retry, no sleep: one more check of the condition.
5. `packages/cli/test/helpers/records/records-on-remote.ts`: extend the JSDoc of `recordFile`: a test that then runs a `bernard` command must wait on the remote (`bernard status`), since the line may not be pushed yet.

If `recordCommits` reads the clone as well as the remote, step 3 waits on the remote through `status` for the commit's effect instead; the implementer checks its helper and picks the remote read.

## Decisions

- No retry and no fixed sleep in the tests: each wait is on an observable state of the remote, as the ticket requires.
- `until` keeps its signature; the last check is internal.
- Other test files are not audited; the ticket scopes the fix to these two files and the helpers.

## Acceptance criteria

- Both files pass with the push delayed by 2 s: locally, uncommitted, add `await new Promise((r) => setTimeout(r, 2000))` in `pushLater` of `packages/cli/src/adapters/git/records.ts` before `pushBranch`, run `pnpm test:int packages/cli/test/answers/inbox.int.test.ts` and `pnpm test:int packages/cli/test/resume/fresh-ticket.int.test.ts` (21 tests), then remove the delay and run them again: they pass.
- No retry or fixed sleep added to the tests: review of the diff.
- The checks of `CONTRIBUTING.md` pass (`pnpm lint`, `pnpm test`, typecheck); `git diff` shows no change under `packages/cli/src/`.

## Demo

None. The ticket changes no feature of the factory, only the reliability of its tests, so there is nothing for `demo/` to show; `demo/README.md` is unchanged. Logged as a decision.
