# Plan: the run mirror copies only what changed (issue #26)

No ADR: the change keeps the mirror's contract (`MirrorRuns`, one tar per workspace per pass, nothing deleted) and only narrows what a pass sends. The IDRs do not state how the mirror copies, so none changes (checked with a grep of `docs/idr/` and `docs/adr/`).

## Approach

`packages/cli/src/adapters/coder/run/mirror.ts` today exports `mirrorCoderRuns`, a stateless function. The `since` of each workspace must live in memory for one `bernard view`, so it becomes a factory:

- `createCoderRunMirror(): MirrorRuns` holds `since: Map<workspace name, string>` in its closure and returns the pass function (today's body). `packages/cli/src/bin.ts` (`mirrorRuns`, line ~152) calls the factory where it builds the `RunMirror`, so a view gets one mirror, and `followMirror` (`runners/run-mirror.ts`) is unchanged: it already calls the same `MirrorRuns` every 2 s.
- `since` is a UTC date `YYYY-MM-DD HH:MM:SS`, read from the workspace's own clock, never the laptop's.

### The remote script

Pass `n` on workspace W runs, in one `coder ssh`:

1. `cd <runs folder> 2>/dev/null || exec tar -cf - -T /dev/null` (as today: no folder, empty archive. For the dated protocol the date is printed first, see below).
2. `TZ=UTC date '+%Y-%m-%d %H:%M:%S'` is written to stdout first, as one line, before any tar byte. It is taken before `find` runs, so a file that changes during the pass is newer than the next `since`.
3. First pass, after a failure, or when the last pass did not copy W: `find . ! -name '*.tmp'`'s whole content, i.e. the same `tar -cf - .` as today. Otherwise `find . -newerct '<since>' ! -name '*.tmp'` (files **and** folders, no `-type f`, and `-newerct`, not `-newermt`), written to a list file in a `mktemp` (not a pipe: a pipe loses `find`'s exit code), checked with `|| exit`, then `tar --no-recursion -cf - -T list`. The `.` entry is always matched when the folder changed, so the mirror's folders get their modification time.
4. The tar-warning tolerance stays: `|| [ $? -eq 1 ]` on the tar, and the GNU/BSD tar differences (`--no-recursion` is read by both, `-T` by both) are covered by the existing fake tar paths.
5. `*.tmp` is excluded in both modes, so GNU tar never exits 2 on a vanished snapshot temp.

The date format is the only one both GNU and BSD `find -newerct` read (`TZ=UTC`, space-separated), which matters because the tests run the script on the developer's machine.

### Splitting the stream

The date line leads the stdout of `coder ssh`; the tar follows. `copy` reads the first line from `ssh.process.stdout` (a small reader that consumes bytes up to the first `\n`, then pipes the remainder, including any already buffered, into tar's stdin) instead of piping directly. When `ssh` closes before a full line, there is no date and the pass fails as today (its stderr names the cause).

`copy` returns `{ failure, since }`: `since` is set only when the pass succeeded. The pass function then stores it for W; on a failure, or when W was not copied this pass (agent not ready, workspace gone from the list), it deletes W's entry, so the next pass copies the whole folder. Entries of workspaces no longer listed are dropped too.

A `find` that fails exits non-zero from the script, ssh exits with that code, and the existing failure path reports `workspace <name>'s runs were not copied: ...`. The error message of `find` goes to stderr and appears through `failure(stderr)`.

## Files changed

- `packages/cli/src/adapters/coder/run/mirror.ts`: factory, script, date-line splitting, `since` bookkeeping.
- `packages/cli/src/bin.ts`: use `createCoderRunMirror()`.
- `packages/cli/test/coder/run-mirror.int.test.ts`: build the mirror with the factory in its `mirror` helper (one per test, or one shared by the two-pass tests); new tests below. The fake `coder ssh` already runs the script with `bash -c "$5"`; `$5` is still the remote script, so the fake needs no change besides a `find-broken` fault (a `find` on the PATH that exits 1 with a message), like the `growing` fault.
- `demo/scripts/run-mirror.sh` (new, modelled on `coder-timeouts.sh`), `package.json` (`demo:run-mirror`), `demo/README.md` (a bullet under _What it shows_ and a line in the commands list).
- `CONTEXT.md` / glossary: no new term (the mirror is not a glossary term; "run mirror" stays code vocabulary).

## Decisions

- Factory over a module-level map: one mirror per view, no shared state across tests or views (the ticket asks for it).
- Date taken before `find` on the workspace's clock: a clock skew cannot lose a file, and a file that grew during the pass is sent again (at worst a file is sent twice).
- Date line first on stdout rather than a second `coder ssh` call or a sidecar file: one round trip per pass, as the ticket's macro-strategy draws it.
- A listing file in a `mktemp` removed on exit (`trap`), not `find | tar`, to keep `find`'s exit code.
- Failure or non-copy forgets `since`: the whole folder is copied next, as the ticket says.
- Out of scope as the ticket: sending only the tail of a grown file, and `pnpm dev:viewer` (#29).

## Acceptance criteria

Tests in `run-mirror.int.test.ts`, on the fake `coder` and the real `tar`/`find` of the machine:

1. Two passes: first copies the whole folder; after changing one file in the workspace (sleep past the second boundary of `-newerct` as needed), the second pass's mirror receives it and a file left untouched is not re-sent (checked by deleting the untouched file from `into` between passes and seeing it stay absent, and by the changed file's new content).
2. Only an attempt's log grew: the mirror's run folder modification time moves forward (compare `statSync(...).mtimeMs` before and after the second pass), proving folders are sent.
3. A failed pass (`broken` fault) followed by a healthy one copies the whole folder (the file removed from `into` between passes reappears).
4. A failing `find` (new `find-broken` fault) makes the pass report `workspace <name>'s runs were not copied: ...` and not an empty successful copy; the following pass copies the whole folder.
5. The existing tests keep passing with the factory (GNU/BSD warnings, `growing`, `padded`, `cut`, timeouts), also showing the date line splitting does not break the drain of bsdtar's padding.
6. Demo: `pnpm demo:run-mirror` runs the file's mirror scenarios (`vitest run test/coder/run-mirror.int.test.ts -t 'changed'`-style filter on a shared `describe` title, as `coder-timeouts.sh` does), without Coder or a token; listed under _What it shows_ in `demo/README.md`.

Run only `pnpm test:int packages/cli/test/coder/run-mirror.int.test.ts` and `packages/cli/test/view-remote-runs.test.ts` (the latter types against `MirrorRuns`, unchanged).
