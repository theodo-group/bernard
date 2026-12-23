# 01 — The run mirror copies only what changed

Graph: `ticket`
Depends on: none

## Goal

A pass of the run mirror copies only the files and folders of a workspace's runs folder that changed since that workspace's last copied pass, as `docs/features/issue-26/plan.md` describes.

## Scope

- `packages/cli/src/adapters/coder/run/mirror.ts`: `createCoderRunMirror(): MirrorRuns` replaces `mirrorCoderRuns` and keeps each workspace's `since` in memory; the remote script prints the workspace's UTC date (`TZ=UTC date '+%Y-%m-%d %H:%M:%S'`) first, then `find . -newerct '<since>' ! -name '*.tmp'` (files and folders) into a `mktemp` list checked with `|| exit`, then `tar --no-recursion -T`; the pass reads the date line before piping the rest into tar.
- `packages/cli/src/bin.ts`: builds the mirror with the factory.
- `packages/cli/test/coder/run-mirror.int.test.ts`: the `mirror` helper uses the factory; new tests below; a `find-broken` fault on the fake `coder`.
- `git grep mirrorCoderRuns` finds every other file naming it: list and update them (docs, README, IDRs, demo included).

## Acceptance criteria

1. Over two passes on one mirror, the first copies the whole folder; after one file changes in the workspace, the second sends only it: an untouched file deleted from the mirror between the passes stays absent, and the changed file has its new content.
2. When only an attempt's log grew, the modification time of the run's folder in the mirror moves forward after the second pass.
3. A failed pass is followed by a copy of the whole folder: a file removed from the mirror between the passes reappears. So is a pass that did not copy the workspace.
4. A `find` that fails is reported as `workspace <name>'s runs were not copied: ...`, not as an empty successful copy, and the next pass copies the whole folder.
5. A `*.tmp` file is never listed, and one renamed during a pass does not fail it.
6. Existing behaviour kept: the GNU and BSD tar warnings stay handled, nothing is deleted from the mirror, and the `growing`, `padded`, `cut` and timeout tests of `run-mirror.int.test.ts` still pass; a folder that does not exist still gives an empty copy.
7. `bin.ts` creates one mirror per `bernard view`, and `packages/cli/test/view-remote-runs.test.ts` still passes.

Run only `pnpm test:int packages/cli/test/coder/run-mirror.int.test.ts` and the view-remote-runs test.

## Leaves out

- The demo script and its README entry (ticket 02).
- Sending only the end of a grown file; `pnpm dev:viewer` on a remote runner (#29).
