# Apply the review comments left unresolved

## Goal

Apply the review threads that are still open on merged or open pull requests, where the code of today still has the concern raised and no reply settled it.

## Scope

- `packages/orchestrator/src/session/write-scope.ts`
- `packages/orchestrator/src/session/write-scope.test.ts`
- `docs/idr/handoffs-and-review.md`
- `docs/idr/telemetry-and-viewer.md`
- `packages/cli/test/records/branch.int.test.ts`
- `packages/cli/src/answers/resume-command.ts`
- `packages/cli/src/answers/resume-command.test.ts`
- `packages/cli/src/runners/shell.ts`
- `packages/contracts/src/pipeline/call-params.ts`
- `packages/contracts/src/pipeline/pipeline.test.ts`
- `demo/README.md`
- `docs/glossary/pipeline.md`
- `packages/cli/src/viewer/generated-names.ts`
- `packages/cli/test/feature/generated-feature-from-the-viewer.int.test.ts`
- `packages/cli/src/feature-name.ts`
- `packages/cli/src/feature-name.test.ts`
- `packages/cli/test/feature/generated-feature-name.int.test.ts`
- `packages/cli/test/helpers/projects/cli-project.ts`
- `packages/cli/test/helpers/runs/terminal.ts`
- `packages/cli/test/helpers/machine/tmux.ts`
- `packages/cli/src/runners/git/steps.ts`
- `biome.json`
- `scripts/biome/arrow-return-type.grit`
- `packages/cli/test/repo/checks/lint-rules.int.test.ts`

## Acceptance criteria

1. `packages/orchestrator/src/session/write-scope.ts` (PR [#177](https://github.com/theodo-group/bernard/pull/177)): the catch block keeps the save error in a mutable `unsaved` variable. Handle that error in the catch block beside `restoreError`, with no mutable variable. Check: `write-scope.test.ts` still passes, and the code has no `let unsaved`.
2. `docs/idr/handoffs-and-review.md` (PR [#176](https://github.com/theodo-group/bernard/pull/176)): remove the reference-style cross-referencing of the _Decisions_ list that the reviewer says will be deprecated. Check: the section no longer lists ADR links, and `pnpm` docs checks pass.
3. `docs/idr/telemetry-and-viewer.md` (PR [#176](https://github.com/theodo-group/bernard/pull/176)): the route table under `/api/` duplicates what the code holds. Drop it and refer to the file where the routes are defined (`packages/viewer/server/api.ts`). Check: no route table remains and the file named is the one that holds the routes.
4. `packages/cli/test/records/branch.int.test.ts` (PR [#175](https://github.com/theodo-group/bernard/pull/175)): move the setup repeated across the tests (around the remote-read tests) to a `beforeEach`. Check: the tests pass and the setup appears once.
5. `packages/cli/src/answers/resume-command.ts` (PR [#162](https://github.com/theodo-group/bernard/pull/162)): `quoteForReading` and `quoteValue` are shell-quoting helpers; extract them to the shared shell helper `packages/cli/src/runners/shell.ts` beside `quote`. Check: `resume-command.test.ts` passes and the helpers are no longer defined in `resume-command.ts`.
6. `packages/contracts/src/pipeline/call-params.ts` (PR [#158](https://github.com/theodo-group/bernard/pull/158)): the reviewer found a function that looks common (`paramsTaken`, `refusalOf`) and asks whether it exists elsewhere and should be shared. Look for an equivalent in the codebase; reuse it or extract it to a shared util used by both. When none exists, leave a reply saying so and change nothing. Check: no duplicate of the helper remains, `pipeline.test.ts` passes.
7. `demo/README.md` (PR [#157](https://github.com/theodo-group/bernard/pull/157)): the `viewer-generated.sh` row has an extra sentence. Reduce it to a concise description. Check: the row is one short phrase.
8. `docs/glossary/pipeline.md` (PR [#157](https://github.com/theodo-group/bernard/pull/157)): remove the self-explanatory entry the reviewer pointed at (the **Pipeline** entry at line 7), and its references where they would break. Check: the glossary has no such entry and the docs checks pass.
9. `packages/cli/src/viewer/generated-names.ts` line 15 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): `generatedNames` is hard to follow. Rewrite it with smaller pure functions, no mutable variables and no nested functions. Check: the viewer launch tests pass, `generated-feature-from-the-viewer.int.test.ts` included, and each new function is tested on its own where it is pure.
10. `packages/cli/src/viewer/generated-names.ts` line 64 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): `try`/`catch` that releases the reserved name. Make explicit which error is considered, with a result-type (monad) pattern instead of a bare catch. Check: a refused launch and a thrown launch both release the name.
11. `packages/cli/src/viewer/generated-names.ts` line 75 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): this `try`/`catch` is of a different logic from the rest. Decide whether it belongs there and move it where it does. Check: the reservation logic is in one place and the tests pass.
12. `packages/cli/src/feature-name.ts` line 30 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): in `generatedNameTaken`, name each of the three conditions with a constant, and write the function as an arrow function if no logic precedes its return. Check: `feature-name.test.ts` passes and each boolean has a name.
13. `packages/cli/test/feature/generated-feature-name.int.test.ts` line 11 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): the setup paragraph is unnamed. Add a pipeline builder for the tests or reusable fixtures (in `packages/cli/test/helpers/projects/cli-project.ts`) with a meaningful name. Check: the test reads without the raw paragraph and other int tests can use it.
14. `packages/cli/test/feature/generated-feature-name.int.test.ts` line 83 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): move the repeated setup to a `beforeEach`, and do the same in the neighbouring test files that share it (`generated-feature-from-the-viewer.int.test.ts`). Check: the tests pass.
15. `packages/cli/test/helpers/runs/terminal.ts` line 8 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): `quoted` is a utility other tests could use. Move it to a shared helper in `packages/cli/test/helpers/machine/`. Check: `terminal.ts` imports it.
16. `packages/cli/test/helpers/runs/terminal.ts` line 64 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): the condition of `exited` (`existsSync(exit) && readFileSync(exit, 'utf8').trim() !== ''`) is unreadable. Name it. Check: the condition is a named constant or function.
17. `packages/cli/test/helpers/runs/terminal.ts` line 27 (PR [#157](https://github.com/theodo-group/bernard/pull/157)): route all tmux calls through one wrapper holding the terminal's context, such as `new Tmux(dir, env)` with `exec(command)`, `capturePane()` and `close()`, in `packages/cli/test/helpers/machine/tmux.ts`. Check: `terminal.ts` has no direct `execFileSync` on tmux and the int tests using it pass.
18. `packages/cli/src/runners/git/steps.ts` line 32 (PR [#153](https://github.com/theodo-group/bernard/pull/153)): `attemptOf` has a return type on an arrow function. Remove it, then add a lint rule banning return types on arrow functions (`scripts/biome/arrow-return-type.grit`, registered in `biome.json`) and cover it in `lint-rules.int.test.ts`. Check: `steps.ts` has no return type on an arrow function, and the rule flags one in the lint-rules test.

## Out of scope

- Existing arrow functions with a return type in files outside this scope: the rule of criterion 18 is registered with an override that leaves those files out, so the rest of the codebase is fixed in a later ticket.
- Threads whose concern the code no longer has: none were left out; all 18 threads still apply.
- Vulnerabilities: the audit found none.
