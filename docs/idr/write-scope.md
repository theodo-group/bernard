# Write scope

How the files a step changed are compared with the ones it may write, what happens to the others, and how a human lets some through.

- **A project configures it in**: [Restrict what a step may write](../recipes/graphs.md#restrict-what-a-step-may-write) and [Pipeline](../overlay/pipeline.md).
- **A human allows a path with**: [Let a step write outside its scope](../recipes/operate.md#let-a-step-write-outside-its-scope).
- **Its words**: _Write scope_ and _Allowance_ in the [glossary](../glossary/pipeline.md).

## What is checked

- Every agent and command step that has a scope, whatever it returned: `passed`, `failed` or `blocked` (ADR-0059). Gates and interactive steps are not.
- A step with no scope is not checked, unless it is a lane beside one that has a scope: it may then write nothing.
- The check is the only thing that holds a scope. The session reads it in `writeScope` and in its instructions, and no permission rule of the harness carries it (ADR-0014).

## The checkpoint

- Before the session, the runner commits the whole working tree on no branch, untracked files included and ignored ones left out. A step answers for its own changes only.
- Its id is in the step folder, where a rejoin reads it, and in the step's `result` line.
- Each new run of the step takes another, after a crash too. A check that runs again uses the one it had.
- The lanes that run a single step share one, taken when the parallel step is entered, and a crash of theirs keeps it. Each step of a lane that calls a segment takes its own.

## The check

- It compares the checkpoint with the working tree by content: what the step committed counts, and a rename is a deletion and an addition.
- A glob matches folders that start with a dot. A `!` excludes nothing.
- `.pipeline/` is never checked, nor is an untracked file that matches an ignore rule. A lane may also write what its siblings' scopes hold.
- No other file is exempt, a generated one included.
- Beside a lane still running, a check that finds nothing ends at once. One that finds a file waits until no session of the working copy runs, then looks again.
- What a write outside every lane's scope does to the lanes is in [Parallel steps](steps-and-endings.md#parallel-steps).

## A write outside the scope

- The patch is saved first, then each file goes back to the checkpoint. `HEAD` does not move: a commit the step made stays in the branch.
- `passed` and `failed` become `failed` with the class `out-of-scope-write`, in place of the step's own class and error. It is routed, and counted, like any failure.
- `blocked` stays `blocked`, and its error says what was restored.
- The outcome lists the files in `restored`. For a ticket's step, `bernard status` and the viewer offer to allow them, each as a glob that matches that path only.
- A session that crashed is compared and restored too, before the crash is recorded. Nothing lists what was restored, but the patch is in the attempt's folder.

## The patch

- `out-of-scope.patch` in the attempt's record folder, then `out-of-scope-2.patch` when a check that ran again found more to restore.
- It leaves binary files out. The error of a `failed` outcome names them, not that of a `blocked` one.
- A secret in it or in a file's name stops the run ([IDR](records-and-resume.md#secrets)).
- A patch that cannot be saved does not stop the restore. The error of a `failed` outcome says the changes are lost.

## A check that cannot run

- Each of its git calls is tried three times. Listing the changed files and restoring them have 60 s each time (ADR-0059).
- When they keep failing, the step is `blocked` with the git error, and holds the outcome of its session. It is no crash and no failure.
- A `retry` checks again, with no session, then routes that outcome. If the checkpoint is gone, the step runs again as a new attempt.
- The check of a crashed session is tried once. When it fails, its error joins the crash's.

## An allowance

- `allow` adds its globs to the scope of every step of the ticket that has one, for the rest of the ticket or until a fresh start (ADR-0060). It also widens a lane with no scope beside one that has a scope. A feature's own steps take none.
- A path is refused when it is empty, absolute, holds `..` or is under `.pipeline/`.
- The files put back are those the parked step had `restored` that the globs match, from its latest patch. In a parallel step, that is the first lane that failed: what another lane's check restored stays in that lane's patch. One applied already is left as it is, and nothing is merged.
- The order is: the patch is tried, the files are put back, the event is recorded. A conflict stops the resume before anything changes.
- A step that holds an unchecked session is checked again with the wider scope: nothing is put back and no session runs.

## Where it lives

- `packages/orchestrator/src/session/write-scope.ts`: the check, the globs and the outcome.
- `packages/orchestrator/src/session/live-sessions.ts`: the wait for the lanes that share a working copy.
- `packages/orchestrator/src/step/node.ts`: `checking`, and what a retry and an allowance do.
- `packages/orchestrator/src/step/request.ts`: the scope of a step, its lane's siblings and the ticket's allowances.
- `packages/cli/src/runners/working-copy/working-copy.ts`: the checkpoint, the comparison, the restore and the patch.
- `packages/cli/src/session/resume.ts`: `--allow`.
- `packages/contracts/src/record/record.ts`: the paths an allowance refuses.
- `packages/contracts/src/pipeline/lane-problems.ts`: the scopes of lanes that overlap.

## Decisions

- [ADR-0014](../adr/0014-what-a-step-may-change.md): a scope per step, checked after it.
- [ADR-0059](../adr/0059-the-scope-check-is-a-step-of-its-own.md): the check is recorded apart from the session.
- [ADR-0060](../adr/0060-how-a-human-allows-a-step-to-write-outside-its-scope.md): a human's event widens the scopes of one ticket, and the changes are kept as a patch.
