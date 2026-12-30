# The branch a feature works on

Accepted · 2026-10-27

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

The feature branch named by its first step's slug. A feature has its own branch, which its upstream steps publish their documents on, and which its tickets start from and target by default (ADR-0051 has the other mode).

- **Only a passed step names it.** The first slug a passed step returns is kept, and the later ones are ignored.
- **Nothing is pushed until a step is done.** Until then the branch has no upstream, so a run that stops before leaves nothing on the remote.
- **A named branch keeps its name for good**, across `bernard run --fresh` too: deleting or renaming it on the remote would close the pull requests that target it. A fresh run resets it instead.

This amends ADR-0022, whose upstream steps worked on the base branch.

## Consequences

- The first upstream step of a project's pipeline should return a slug. One that does not leaves the branch unnamed.
- A failed upstream step's leftovers stay uncommitted in the feature's working copy until a later step passes.
- A feature ends with one more merge, the feature branch into the base branch, which the team does.
- Feature ids that are prefixes of each other with a hyphen, such as `49` and `49-x`, can match each other's branches.
