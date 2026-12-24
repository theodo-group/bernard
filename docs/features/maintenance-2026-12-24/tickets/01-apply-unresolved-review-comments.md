# Apply the review comments left unresolved on three pull requests

Depends on: none

Graph: `review-comments`

## Goal

Four review threads still hold on today's code, and one asks for a shorter guide. Apply them.

## Scope

- `CONTRIBUTING.md`
- `packages/cli/src/runners/git/steps.ts`
- `packages/cli/src/runners/runner.ts`
- `packages/cli/src/runners/run-host.ts`
- `packages/cli/src/runners/agent-attempt.ts`
- `docs/recipes/operate.md`

A test file is touched only if a rename breaks it (`packages/cli/src/runners/runner.test.ts`).

## Acceptance criteria

1. `CONTRIBUTING.md` (pull request #145, <https://github.com/theodo-group/bernard/pull/145>): the "Check / What it proves" table restates what the check scripts already hold. Replace it with a pointer telling readers (and agents) to read the checks in `scripts/checks/` themselves. Check: the table is gone, the pointer names the folder, and the `docs` check stays green.
2. `packages/cli/src/runners/git/steps.ts` (pull request #122, <https://github.com/theodo-group/bernard/pull/122>): `gitSteps` declares its return type `Pick<Runner, 'stopAttached' | 'run' | 'rejoin'>` explicitly. Drop it if TypeScript infers it identically. Check: no return annotation on `gitSteps`, and `pnpm typecheck` passes.
3. `packages/cli/src/runners/git/steps.ts` (pull request #122): `where: string` in `runStep`'s options says nothing. Rename the concept to a name that tells what it is (the environment of a ticket), or give it a branded type, consistently with the `where` fields of `RunnerEvent` in `runners/runner.ts` and `run-host.ts` that the same value flows through. Check: `runStep` has no bare `where: string`, and typecheck passes.
4. `packages/cli/src/runners/agent-attempt.ts` (pull request #122): `outcome` assigns `let answer` inside a `try`, then checks the exit code. Remove the mutable variable: return the answer once the exit code is checked, as the reviewer's suggestion shows. Check: no `let answer` in `outcome`, and the behaviour is unchanged (a missing exit code still crashes, a throwing driver still crashes with its stderr).
5. `docs/recipes/operate.md` (pull request #113, <https://github.com/theodo-group/bernard/pull/113>): the section "Suggest improvements to your overlay from past runs" is long for one feature. Cut it to what a reader needs to run it and review its pull request, without losing a fact the config or the commands depend on. Check: the section is clearly shorter and the `docs` and `site` checks stay green.

## Out of scope

- Renaming `where` outside the types the `runStep` options flow through (`coder/runner.ts`, `held-message.ts`, `process-run-host.ts`): the thread targets `steps.ts` only.
- Rewriting other sections of `CONTRIBUTING.md` or `operate.md`.
