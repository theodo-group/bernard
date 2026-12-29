# Plan: the review bundle carries every file, whatever its name

Ticket: #100. No ADR: the change fixes `core/scripts/build-bundle.mjs` and follows #97's `shownPath`. No IDR rule changes.

## Approach

All changes are in `core/scripts/build-bundle.mjs`, which stays standalone (no workspace import).

1. `git()` passes `--literal-pathspecs` and drops `-c core.quotePath=false`. `hunks` then gives git the exact name, so `src/[a].ts` no longer matches `src/a.ts`, and its removed lines and `-- a/src/a.ts` header no longer leak in.
2. Both `git diff --name-status` calls and `git ls-files --others` get `-z`.
3. `parseNameStatus` reads the NUL-separated output: a status token, then one name (two for `R`/`C`, of which the second is kept). `changedFiles` splits the untracked list on NUL.
4. A local copy of `shownPath` (control and format characters, `\p{Cc}\p{Cf}`, to `\uXXXX`) is used where a name is printed: the manifest line and the `=====` header. Matching (`--list-only`, content reading) keeps the raw name.
5. On a range, `newContent` no longer uses `|| null`. A `gitOrNull` helper returns `null` only when `git show <head>:<path>` fails, so an empty file added in `A..B` has content `''` and is in the bundle, as on the working tree.

## Decisions

- Keep the second name of a rename or copy, as today (the ticket says so).
- A name that is not valid UTF-8 stays `unreadable` (ticket, "Not covered").
- `--list-only` prefixes compare against the raw name, so an unusual name under a prefix is `listed only`.
- No comment added beyond a warning on `--literal-pathspecs`, as CLAUDE.md allows warnings.

## Files changed

- `core/scripts/build-bundle.mjs`
- `packages/cli/test/bin/review-bundle.int.test.ts`: tests written first (red, then green)
- `demo/scripts/maintain/review-bundle-names.sh`, `package.json` (`demo:review-bundle-names`), `demo/README.md`

## Tests (acceptance criteria)

In `review-bundle.int.test.ts`, with a temp repo, each case on the working tree and on a range `A..B`:

- Names with a tab, a quote, a line break and a leading space are reviewable, with their own changed lines. The manifest and header show `\u000a` and `\u0009`, and no raw line break forges a line.
- `src/[a].ts` beside `src/a.ts`: one changed line for `[a].ts`, and no removed line or diff header of `a.ts` in its section.
- An unusual name under a `--list-only` prefix is `not included: listed only`.
- An empty file added in a range is in the bundle (`Reviewable files` counts it).
- A range run prints no `fatal: path ... does not exist` on stderr.
- The reproduction of the ticket gives `Files: 7, Reviewable files: 7`.
- A deleted file and a binary file are still left out with their true reason.

`CONTRIBUTING.md` checks: run them (lint, types, tests) before the step ends.

## Demo

`pnpm demo:review-bundle-names` (`demo/scripts/maintain/review-bundle-names.sh`, no Coder, no token): builds a temp repo with the ticket's files, runs `bernard review-bundle`, and fails unless 7 of 7 files are reviewable and `src/[a].ts` shows one changed line. Listed under _What it shows_ in `demo/README.md`.
