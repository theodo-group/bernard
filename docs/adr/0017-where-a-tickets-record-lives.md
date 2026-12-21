# Where a ticket's record lives

Superseded by ADR-0063 · 2026-10-15

## Context

ADR-0009 put the pipeline state and the handoffs in the project repo, but said neither where nor who writes them. A run left them scattered: the outcomes in the orchestrator's trace, on the machine that ran it, and the steps' handoffs under the git-ignored scratch directory of each workspace, gone with it. Nothing could be audited from the repo.

## Criteria

1. **Auditable from the repo**: a workspace is disposable and its scratch directory is never committed, so what is left there is gone with it.
2. **Every attempt recorded**: the attempts after the pull request, such as the merge or a resolved conflict, would otherwise never be recorded.
3. **No conflict between parallel tickets**: tickets in parallel would conflict on a shared state file.

## Options

- **Keep them in the scratch directory.** A workspace is disposable, and the scratch directory is never committed (1).
- **A record per ticket, committed on its branch.** After each step, the runner commits the record alone, on the branch the working copy is on, and pushes it (1, 2). Each ticket writes only its own record, so tickets in parallel never conflict over it (3).
- **Commit them only with the pull request.** The attempts after it (the merge, a resolved conflict) would never be recorded (2).
- **One state file per feature, written by every ticket.** Tickets in parallel would conflict on it (3).
- **A database.** ADR-0009 rejected it, and nothing since gave a reason to revisit it.

## Comparison

| Option | 1. Auditable | 2. Every attempt | 3. No conflict |
| --- | --- | --- | --- |
| The scratch directory | 🔴 | ⚪ | ⚪ |
| A record per ticket, on its branch | 🟢 | 🟢 | 🟢 |
| Only with the pull request | ⚪ | 🔴 | ⚪ |
| One state file per feature | ⚪ | ⚪ | 🔴 |
| A database | 🔴 | ⚪ | ⚪ |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A record per ticket, committed on its branch. Each ticket has a **record**: `<features>/<feature>/.pipeline/<ticket>/`, and `feature/` for the upstream steps.

- `log.jsonl` is the record's log: one line per step result, with its outcome (ADR-0012). The orchestrator appends it after each step. ADR-0020 extends it to every event of the run.
- `<step>-<attempt>/` holds what later steps and reviewers read: that step's handoff, `handoff.json`, which the runner writes from the step's answer (ADR-0025), such as a code review's merged findings or a validation's report; and the files the step produced for review, such as a pull request's description. The step receives the directory as `handoffDir` in its request. Working files, such as the review bundle and each reviewer's report, stay in the scratch directory.
- After each step, the runner commits the record alone, on the branch the working copy is on, and pushes it: a ticket's record to the ticket's branch on the remote, setting it as the upstream, so a ticket that has not reached its pull request is still on the remote; the feature's record to the base branch. A ticket's branch holds its whole record; the merge brings it to the base branch. The push runs in the background, so the next step does not wait on the remote; whatever reads or rewrites the remote, and the end of the run, waits for it. A line that publishes the feature's branch is pushed before the run moves on, as its tickets start from it.
- Each ticket writes only its own record, so tickets in parallel never conflict over it.
- The record is outside every write scope (ADR-0014): a step adds its files for review there.

A record that cannot be written stops the run, and no line is written after it: a record with a lost line is one no resume can replay. A resume runs the step again, as a crash.

This settles where the handoffs and the log live. Resuming an interrupted run from the repo stays open: nothing here stores the machines' state.

## Consequences

- A ticket's branch carries a commit per step, `chore(pipeline): record <step> #<attempt>`, besides the change itself.
- A project marks `.pipeline/` as generated in its `.gitattributes` (`linguist-generated`), so that its forge folds the record in pull request diffs.
- A step that commits or pushes leaves `.pipeline/` to the orchestrator.
- The runner needs to write and commit in the working copy, as it already reads and restores it for write scopes.

Amended by ADR-0042: a secret leak in a record is fatal, not a warning.

Amended on 2026-11-16: any record that cannot be written stops the run, not a warning. A lost result line of a feature's plan let its tickets step run and record, which left a record no resume could replay.
