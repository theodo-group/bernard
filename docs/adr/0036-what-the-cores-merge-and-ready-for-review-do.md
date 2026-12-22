# What the core's merge and ready-for-review do

Accepted · 2026-10-29

## Context

ADR-0015 left merging, resolving conflicts with the base and applying a reviewer's comments to the projects, and ADR-0004 keeps external tools out of the core. Folding `fix-ci` into `pull-request` (ADR-0015, ADR-0027) gave the core a `pull-request` skill that did more than open the pull request: it needed the branch up to date with its base to get a meaningful green, and a forge, which the forge port gives it (ADR-0027).

Most of that skill was a deterministic command, `bernard pull-request`: the merge of the base, the push, the pull request, the wait for the checks. Running it in a harness session cost tokens and added variance, and a flaky check could not be told from a failing one. ADR-0052 made a command step, and ADR-0056 made the end of a ticket and of a feature a drawn step. The core's delivery has to be rebuilt on both: what is a model's job, and what is a command's.

## Criteria

1. **Deterministic where it can be**: the git and forge work runs with no session, no tokens and no variance.
2. **A meaningful green**: the checks that decide are those of a branch up to date with its target.
3. **History kept**: no force push, because the orchestrator and other branches sit on the branch's history.
4. **Atomic commits**: the session commits, grouped by meaning. The ticket's record and scratch files stay out of them.
5. **Written once**: every project would otherwise write the same steps, for its forge.

## Options

- **The `pull-request` skill drives `bernard pull-request`, as before.** One session commits, resolves, runs the command, reads its text (`CI_GREEN`, `RESUME:`, `STOP_REASON`) and fixes a red CI. The model sits between the command and the orchestrator, so its work is no longer deterministic (1 🔴). It meets 2 to 5.
- **Each project's own steps.** Every project writes the same skill for its forge (5 🔴).
- **Rebase onto the target and force-push.** The orchestrator's commits and a stacked base sit on the branch's history, so a force push rewrites what others stand on (3 🔴).
- **Commit everything left in the working copy from the command.** It would stage the ticket's record and scratch files (4 🔴).
- **Two core segments, each a skill, a command and a fix.** `merge` and `ready-for-review` (ADR-0056) hold a step that prepares the branch with the `prepare` skill (`prepare`, `describe`), a command step that does the git and forge work (`land`, `publish`), and a skill that fixes a red CI (`ci-fix`). The command reports through its exit code and `result.json` (ADR-0052), so the graph routes on it and no model reads it (1 🟢). The command merges the target into the branch, so the checks are those of an up to date branch (2). The skills commit in atomic commits (4). It meets 3 and 5.

## Comparison

| Option | 1. Deterministic | 2. Meaningful green | 3. History kept | 4. Atomic commits | 5. Written once |
| --- | --- | --- | --- | --- | --- |
| One `pull-request` skill and its command | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| Each project's own steps | ⚪ | ⚪ | ⚪ | ⚪ | 🔴 |
| Rebase and force-push | 🟢 | 🟢 | 🔴 | ⚪ | 🟢 |
| Commit everything from the command | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| Two segments: skill, command, fix | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Two core segments, each a skill, a command and a fix. It is the only option with no 🔴: a model does what takes judgement, a command does the rest.

- **The sessions** group the change into atomic commits, resolve a conflict with the target, write what the pull request says, and fix a red CI. They push nothing and touch no target branch.
- **The commands** merge the target into the branch, push, open the pull request, wait for the checks and land. They report to the graph, which routes on the kind of failure, so no model reads their output. They keep no state: a retry or a replay runs them twice safely.
- **One skill prepares both endings.** Two would say the same commits, conflict and checks twice, and drift. Only the handoff differs: the one of `ready-for-review` also holds the description.
- **The description is a typed handoff**, so that its schema, not the command, refuses one that lacks a field, and no free text goes on a command line. The command is its only writer, and never changes a title a human edited.
- **The target is merged in, never rebased onto, and no push is forced.** When the target moves while the branch lands, the new merge is a commit no check ran on: its checks are waited for too, so what lands is always a commit whose checks were green.
- **Green is fail-closed.** Checks that never register, never conclude or wait on a person block the step: they never count as green.
- **Whether a push has checks to wait for is the project's to declare**, once for every graph: whether the CI runs on a push without a pull request is a fact of the repository. No run judges it. The checks of a pull request are always waited for.
- **Core defaults.** A project replaces a segment by declaring one of the same name, and never renames it (ADR-0010). The load merges nothing: the declared segment replaces the core's whole.

## Consequences

- The core resolves a conflict with the target before the branch lands or its pull request is made ready. Merging a pull request and applying a reviewer's comments stay the team's, unless a graph writes `merge` after a gate (ADR-0056).
- The forge's half goes through the forge port (ADR-0027), and the skills name no forge tool (ADR-0004).
- A project whose CI does not run on a push is blocked at its first landing until it says so.
- A check that registers late, once the wait for new ones is over, is not waited for.
- A forge that does not tell a run waiting on a person from a running one ends as blocked, later. One that cannot serve a check's log leaves the fix to the project's checks, run locally.
- A project with no forge keeps the segments and swaps their commands for its own scripts.
