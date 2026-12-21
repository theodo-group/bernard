# The branch a feature works on

Accepted, amended by ADR-0041 and ADR-0051 · 2026-10-27

## Context

A feature's upstream steps worked on the project's base branch (ADR-0022). The runner committed the feature's record there and pushed it, so `bernard run` wrote straight to `main`, which a protected base branch refuses, and a run that stopped at its first step left a commit on `main` all the same. An upstream step's documents, such as a plan, were not committed at all: a ticket branch cut from the base branch never saw them.

## Criteria

1. **Base branch untouched**: `bernard run` wrote straight to `main`, which a protected base branch refuses, and a run that stopped at its first step left a commit on `main` all the same.
2. **Documents reach the tickets, once**: a ticket branch cut from the base branch never saw an upstream step's documents, and a ticket's pull request to the base branch would carry the feature's documents and record again.
3. **No half-done remote**: a rename on the remote is a push and a delete, and a run stopped between them leaves two branches.
4. **A readable name, given once**: a truncated title reads badly, and a slug given on the command line would have to be repeated on every run and every resume.
5. **Explicit, no new dependency**: explicit over implicit, so no hidden session outside the records and the write scopes, and no runner that depends on a forge before the forge port exists.

## Options

- **The feature branch named from the issue title.** A truncated title reads badly (4), and the runner would depend on a forge before the forge port exists (5).
- **The feature branch named by its first step's slug.** The runner commits the feature's folder, with the step's documents, on the feature's own branch (1). Until a step returns a slug, the branch is `feat/<feature>` and has no upstream, so nothing is pushed (3). A ticket starts from the feature branch, and its pull request targets it (2). The slug is a short kebab-case name the feature's first step returns in its outcome, and a named feature branch keeps its name for good (4). A feature ends with one more merge, the feature branch into the base branch, which the team does.
- **The slug given on the command line.** Every run and every resume would have to repeat it (4).
- **A slug asked of a model before the first step, outside the pipeline.** Explicit over implicit. A hidden session would run outside the records and the write scopes (5).
- **Tickets that start from the feature branch, with pull requests to the base branch.** Each ticket's pull request would carry the feature's documents and record again (2).
- **The branch pushed from the start, renamed on the remote once the slug is known.** A rename on the remote is a push and a delete, and a run stopped between them leaves two branches (3).

## Comparison

| Option | 1. Base untouched | 2. Documents once | 3. Clean remote | 4. Readable name | 5. Explicit |
| --- | --- | --- | --- | --- | --- |
| Issue title | 🟢 | 🟢 | 🟢 | 🔴 | 🔴 |
| Slug from the first step | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Slug on the command line | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| Slug from a hidden model | 🟢 | 🟢 | 🟢 | 🟢 | 🔴 |
| Pull requests to the base branch | 🟢 | 🟠 | 🟢 | 🟢 | 🟢 |
| Pushed, then renamed | 🟢 | 🟢 | 🔴 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The feature branch named by its first step's slug. A feature now has its own branch, the feature branch:

- Its name is `feat/<feature>-<slug>`. The slug is a short kebab-case name the feature's first step returns in its outcome, as `slug`. Only a `passed` result names the branch: a `failed` or `blocked` attempt's slug is ignored, since the runner publishes passed steps only. The orchestrator keeps the first slug a passed step returns, and ignores later ones. The orchestrator and the runner apply this one rule, `slugOf` in `packages/orchestrator/src/branch.ts`.
- Until a step returns a slug, the feature branch is `feat/<feature>`. Its workspace creates it from the base branch, and it has no upstream, so nothing is pushed: a run that stops before its first step is done leaves nothing on the remote.
- When an upstream step is done, by a session or by a human, the runner commits the feature's folder, which holds the step's documents and its record line, names the branch with the slug if a step returned one and the branch has none yet, and pushes it with its upstream.
- A ticket starts from the feature branch, or from the branch of the ticket it stacks on, and its pull request targets it. The team merges the feature branch into the base branch once its tickets are in.
- Every step request carries `branch`, and a ticket's also `baseBranch`, as ADR-0022 plans. `stackOn` leaves the request. The orchestrator names every branch, with the one function per kind in `packages/orchestrator/src/branch.ts`.
- A feature's workspace created again, as a resumed run does, starts on `feat/<feature>` and checks out the remote's `feat/<feature>-*` if there is one.
- A named feature branch keeps its name for good, across `bernard run --fresh` too: deleting or renaming it on the remote would close the pull requests that target it. A fresh run resets it to the base branch instead. A run asks the runner for the slug of the branch the feature's working copy is on, and writes it in the `start` line of the feature's record. The orchestrator starts with that slug, from the `start` line again on resume, and ignores the slugs its steps return.
- `bernard status` reads a feature's record on its feature branch, and each ticket's on the ticket's branch. Once the team merged a branch and deleted it, the record is where it was merged: a merged feature's records are read on the base branch, and a merged ticket's on the branch its feature's record is read on.

This amends ADR-0022, whose upstream steps worked on the base branch, and settles its last consequence.

## Consequences

- The first upstream step of a project's pipeline should return a slug; one that does not leaves the feature branch as `feat/<feature>`.
- A failed upstream step's leftovers stay uncommitted in the feature's workspace: only a step that is done is published, and only its feature's folder.
- A feature ends with one more merge, the feature branch into the base branch, which the team does.
- Feature ids that are prefixes of each other with a hyphen, such as `49` and `49-x`, can match each other's branches on resume: the runner then refuses to pick one.
