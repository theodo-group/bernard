# Apply the unresolved review comments

## Goal

Apply the review threads that are still open and whose concern the code of today still has.

## Scope

- `CONTRIBUTING.md`
- `docs/recipes/operate.md`
- `packages/cli/src/runners/git/steps.ts`
- `packages/cli/src/runners/agent-attempt.ts`

No test file is listed: neither source file has a unit test beside it. A change in behaviour is checked by the existing tests that cover the runners.

## Acceptance criteria

1. `CONTRIBUTING.md` (line 43, [pull request #145](https://github.com/theodo-group/bernard/pull/145)): the table of checks restates what the codebase already says. Replace it with a pointer telling agents where to read the rules themselves. Check that the table is gone and the pointer leads to the real source.
2. `packages/cli/src/runners/git/steps.ts` (line 32, [pull request #122](https://github.com/theodo-group/bernard/pull/122)): `attemptFor` declares its return type `Attempt` although TypeScript infers it. Remove the annotation, and the import it leaves unused. Check that `pnpm typecheck` passes.
3. `packages/cli/src/runners/git/steps.ts` (line 39, [pull request #122](https://github.com/theodo-group/bernard/pull/122)): `where: string` in `runStep` does not say what it holds. Rename the concept to a clearer term from `CONTEXT.md`, or give it a branded type, in `runStep` and its callers in the same file. Check that no bare `where: string` remains and the typecheck passes.
4. `packages/cli/src/runners/agent-attempt.ts` (line 57, [pull request #122](https://github.com/theodo-group/bernard/pull/122)): `outcome` assigns `answer` with `let` in a `try` block, a mutable variable it does not need. Declare `answer` as a `const` inside the `try`, check `ended.exit` there and return it from that block, as the reviewer suggested. Check that no `let answer` remains and the tests of the runners pass.
5. `docs/recipes/operate.md` (line 228, [pull request #113](https://github.com/theodo-group/bernard/pull/113)): the section on running `optimise` at the end of each feature is judged too long for such a feature. Cut it to what a reader needs, without losing a step they must follow. Check that the section is shorter and that `pnpm docs` still passes.

## Out of scope

- Every other file: the hygiene tickets own them.
- Threads that ask for something other than a change to the code or the docs.
