# A runner without Coder

Accepted · 2026-10-28

## Context

`bernard run` needed a runner, and the only one was Coder. A developer without a Coder deployment, such as one working on this repo, could not run a feature. The orchestrator only knows the `Runner` port (ADR-0004): Coder is one adapter among others.

## Criteria

1. **The checkout left as it is**: the feature's steps in the checkout would hold it for the whole run, and a `git switch` mid-run would commit the feature's records on another branch; symlinks to its ignored files would let a ticket change the developer's own `.env` and settings, and every other ticket's.
2. **Cheap working copies**: a clone is slower to make, heavier on disk, and its branches would need pushing to reach the checkout.
3. **The project's own setup**: the dependencies already have their file, the project's lockfile, and each project starts its services its own way.
4. **A fresh run keeps the review**: deleting a remote branch closes its pull request and its review, and refusing the fresh run leaves the developer a manual step for every ticket.

## Options

- **A clone per ticket.** Slower to make, heavier on disk, and its branches would need pushing to reach the checkout (2). Worktrees share the repo's objects and branches.
- **Git worktrees of the project's checkout.** Every step runs in a worktree, and the checkout itself is left as it is (1). `worktree.copy` copies the checkout's ignored files, such as `.env`, into each new worktree (1), and `worktree.setup`, the project's own command, installs the dependencies and makes a database (3). On `bernard run --fresh`, the branch on the remote is reset to the base, so the pull request open on it stays (4). A session runs with the developer's tools, credentials and files, and worktrees in parallel share the machine's local services and ports.
- **The feature's steps in the developer's checkout, switched to the feature's branch.** It holds the checkout for the whole run, the feature's records go on being committed there while the tickets run, and a `git switch` mid-run would commit them on another branch (1). A worktree gives the feature what a Coder workspace gives it, and the developer reads its documents there or on the pushed branch.
- **A setup file of its own in the overlay.** The dependencies already have their file, the project's lockfile, which every worktree has; only the ignored files and the commands are missing, and the config says both (3).
- **Symlinks to the checkout's ignored files.** A ticket would change the developer's own `.env` and settings, and every other ticket's (1).
- **Delete the pushed branch on a fresh run.** Discarding is local, and deleting a remote branch closes its pull request and its review (4).
- **Refuse the fresh run while the branch is on the remote.** It leaves the developer a manual step for every ticket (4).
- **Services started per ticket by the runner.** Each project starts its services its own way (3). `setup` lets it give each worktree its own, such as a database per worktree, as the demo does.

## Comparison

| Option | 1. Checkout as is | 2. Cheap copies | 3. Project's setup | 4. Fresh run keeps review |
| --- | --- | --- | --- | --- |
| A clone per ticket | 🟢 | 🔴 | 🟢 | 🟢 |
| Worktrees of the checkout | 🟢 | 🟢 | 🟢 | 🟢 |
| The feature's steps in the checkout | 🔴 | 🟢 | 🟢 | 🟢 |
| A setup file in the overlay | 🟢 | 🟢 | 🔴 | 🟢 |
| Symlinks to ignored files | 🔴 | 🟢 | 🟢 | 🟢 |
| Delete the pushed branch | 🟢 | 🟢 | 🟢 | 🔴 |
| Refuse the fresh run | 🟢 | 🟢 | 🟢 | 🟠 |
| Services started by the runner | 🟢 | 🟢 | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Git worktrees of the project's checkout: every step runs on the developer's machine, and the checkout itself is left as it is.

- The feature has a worktree of its own, on its branch, and each ticket in flight one on its own branch.
- The project says how a new worktree is made ready: which git-ignored files of the checkout it gets, and a command of its own.
- A fresh run discards the tickets' working copies and resets their pushed branches instead of deleting them, so their pull requests stay. Coder does the same.
- Both runners run the same git logic, each adapter saying only where its working copies are, how to reach them and how to free them.

Services started per ticket by the runner are rejected for now.

## Consequences

- No isolation from the developer's machine: a session runs with the developer's tools, credentials and files. Its environment variables are the exception: it gets only the machine's basic ones, the forges' sign-in and its harness's credentials.
- Worktrees in parallel share the machine's local services and ports. Keeping them apart is the project's business, through its setup command.
- Git refuses one branch in two worktrees: the developer checks a feature or ticket branch out in the checkout only once its worktree is removed.
