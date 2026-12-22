# 2. The `screenshots` script

Graph: `ticket`. Depends on: none.

## Goal
`.factory/scripts/screenshots` pushes the screenshots of the last passing `ui-review` to the orphan branch `assets/<feature>`, one folder per ticket (plan §7).

## Scope
- `.factory/scripts/screenshots` (executable `#!/usr/bin/env node`, in the style of `verify`: an exported `screenshots({ env, run, ... })`, entry point at the bottom), `packages/cli/test/screenshots-script.int.test.ts` (as `verify-script.int.test.ts`), and any test helper it needs.
- Not `pipelines.ts` (ticket 4 declares the step), not the docs (ticket 5).

## Acceptance criteria
Tests run real git on a bare local `origin`:
1. The first push creates `assets/<feature>` with `<ticket>/<shot>.png`.
2. A second ticket's push keeps the first ticket's folder.
3. A rerun of the same ticket replaces its folder whole and drops a stale file.
4. An empty `screenshots` list pushes nothing and passes.
5. A listed PNG that is missing is `failed`.
6. The latest passing `ui-review-<n>` handoff is read; a stale lower `<n>` is ignored.
7. A rejected push is retried once.
8. The branch is written through a temp clone, never a checkout of the working copy (the working copy's branch and files are untouched).
9. `verify` and its test keep passing.

## Out of scope
Declaring the step in the graph, `docs/github.md`, Chromium.
