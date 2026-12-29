# Review bundle carries every file, whatever its name

Graph: ticket
Depends on: none

## Goal

`bernard review-bundle` lists every changed file whose name is valid UTF-8, with its own changed lines only, and cannot have a name forge a line of the bundle (#100, plan.md).

## Scope

- `packages/cli/test/bin/review-bundle.int.test.ts`: tests first (red, then green)
- `core/scripts/build-bundle.mjs`: stays standalone, no workspace import
  - `git()` passes `--literal-pathspecs` (with a warning comment) and drops `-c core.quotePath=false`
  - both `git diff --name-status` calls and `git ls-files --others` pass `-z`; `parseNameStatus` and `changedFiles` read NUL-separated output (a rename or copy keeps its second name)
  - a local copy of `shownPath` (`\p{Cc}\p{Cf}` to `\uXXXX`) spells names in the manifest line and the `=====` header; matching keeps the raw name
  - on a range, a `gitOrNull` helper replaces `|| null` in `newContent`: `null` only when `git show` fails

## Acceptance criteria

Each runs on the working tree and on a range `A..B`:

1. Names with a tab, a quote, a line break and a leading space are reviewable, with their own changed lines.
2. The manifest and the header show `\u000a` and `\u0009`; no raw line break forges a line.
3. `src/[a].ts` beside `src/a.ts`: one changed line for `[a].ts`, and none of `a.ts`'s removed lines or diff header in its section.
4. An unusual name under a `--list-only` prefix is `not included: listed only`.
5. An empty file added in a range is in the bundle and counted in `Reviewable files`.
6. A range run prints no `fatal: path ... does not exist` on stderr.
7. The ticket's reproduction gives `Files: 7, Reviewable files: 7`.
8. Kept: a deleted file and a binary file are left out with their true reason (`deleted`, `binary`); a name with an accent still works; a name that is not valid UTF-8 stays `unreadable`.
9. The `CONTRIBUTING.md` checks pass.

## Leaves out

The demo script, its `package.json` alias and `demo/README.md` (ticket 02). Non-UTF-8 names.
