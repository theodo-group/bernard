# Make four integration tests independent of the records push

Graph: `ticket`

Depends on: none

## Goal

`inbox.int.test.ts` and `fresh-ticket.int.test.ts` pass however long the driving process takes to push its records. Bernard's behaviour does not change.

## Scope

- `packages/cli/test/answers/inbox.int.test.ts`
  - _refuses a second answer to a gate that no longer waits…_: wait with `run.until` on `project.status()` containing `ticket 01  DONE`, instead of `eventLines(...)`.
  - _refuses an answer while the driving process has no ticket yet…_: after the plan step starts, also wait until `project.status()` contains `plan #1 in progress`.
- `packages/cli/test/resume/fresh-ticket.int.test.ts`
  - _resets one ticket to its base…_: before the final status expectations, wait on the remote for the commit `chore(pipeline): record build #2 of ticket 01` and for the status `ticket 01  waiting on a human at review`. If `recordCommits` also reads the clone, wait through `status` instead.
- `packages/cli/test/helpers/runs/bernard-cli.ts`: in `until`, once the process has ended, check `done()` one last time before throwing `ended before`. Signature unchanged.
- `packages/cli/test/helpers/records/records-on-remote.ts`: extend the JSDoc of `recordFile`: a test that then runs a `bernard` command must wait on the remote (`bernard status`), since the line may not be pushed yet.

No change under `packages/cli/src/`.

## Acceptance criteria

- With the push delayed by 2 s (local, uncommitted: a 2000 ms wait in `pushLater` of `packages/cli/src/adapters/git/records.ts` before `pushBranch`), both files pass: 21 tests out of 21.
- With the delay removed, both files pass again.
- The second-answer test no longer reads the record through `recordFile` to decide it may go on.
- `until` returns when the condition becomes true in the same check where the process ends, and still throws `ended before` when it stays false.
- The other tests of both files keep passing; `block` and `resuming-a-running-step` still pass.
- No retry and no fixed sleep is added to the tests: `git diff` shows none.
- `git diff` shows no change under `packages/cli/src/` and no delay left in `pushLater`.
- The checks of `CONTRIBUTING.md` pass.

## Leaves out

- Any change to Bernard's behaviour or to `pushLater`.
- Auditing other test files for the same race.
- Demo, docs, IDR and ADR: none is needed.
