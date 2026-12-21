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

Git worktrees of the project's checkout. `adapters.runner: { type: 'local' }` runs every step on the developer's machine, in git worktrees of the project's checkout, the folder `bernard run --cwd` points to. The checkout itself is left as it is.

- The feature's steps run in a worktree of their own, `<scratch>/worktrees/<feature>`, on the feature's branch (ADR-0029). A new feature branch starts from the pipeline's `baseBranch` (`main` by default), taken from the remote when it is ahead, and `origin/<base>` when the checkout has no such branch (ADR-0022). A worktree made again, as a resumed run does, takes the `feat/<feature>-*` branch a step named, the checkout's or the remote's, which another checkout pushed, and refuses to pick between several.
- Each ticket runs in its own worktree, `<scratch>/worktrees/<feature>-<ticket>`, on the branch its request names, started from the request's `baseBranch` when the branch is new (ADR-0022).
- The records are committed and pushed as on Coder: the feature's on its branch once a step names it, each ticket's on its branch from its first line. `bernard status` reads them on the remote, whatever the runner.
- A worktree only has the files its branch tracks. `worktree.copy` lists globs of the checkout's files that git ignores, such as `.env`, copied into each new worktree; a tracked file is never copied, so the worktree keeps its branch's.
- `worktree.setup`, an optional shell command, runs in each worktree before its first step of a run, after the copies: it installs the dependencies, makes a database. A resumed run sets up again the worktrees it reuses, whose services may be gone, so `setup` must be safe to run twice. It runs with a session's environment, the machine's basic variables without the factory's own, since it runs scripts a session may have written, such as a package's install hook. A failed setup keeps the worktree, with its work, and the next attempt runs it again.
- `release` removes a `DONE` ticket's worktree and keeps its branch. A worktree that holds uncommitted work is kept, for the developer to look at. A ticket without a worktree has its record read from its local branch.
- `bernard run --fresh` discards each ticket of the feature: its worktree, even with uncommitted work, and its local branch, so that the ticket starts again from its base. The branch on the remote is reset to the base, so the pull request open on it stays. The Coder runner does the same, deleting the ticket's workspace instead of a worktree: a workspace is created on the remote branch when there is one.
- Checkpoints, restores, handoffs and records are the git scripts the Coder runner runs, shared in one git runner over a small port each adapter implements: where the working copies are, how to make one ready and run a script in it, and whether a ticket's branch is read locally or from the remote.
- A base branch neither the checkout nor the remote has fails the feature's step, when its worktree is created. The runner refuses to start when git does not ignore the scratch folder, where every checkpoint of a worktree would take in the others.

Services started per ticket by the runner are rejected for now.

## Consequences

- No isolation from the developer's machine: a session runs with the developer's tools, credentials and files, as the developer would run it. Its environment variables are the exception: a session gets the machine's basic ones, the variables the forges' tools sign in with (`GH_TOKEN`, `GITLAB_TOKEN`, `AZURE_DEVOPS_EXT_PAT` and their config folders) and the harness credentials, not the rest of the factory's environment, such as a tracker's token.
- A Claude Code session runs in auto mode: a classifier blocks what reaches beyond its task, such as sending a credential out or a force push, and the step fails when the session starts in another mode. A model that auto mode does not run fails its step.
- Worktrees in parallel share the machine's local services, such as one database server, and its ports. Keeping them apart is the project's business, through `worktree.setup`.
- A feature branch starts from the freshest base branch, fetched from the remote when there is one. Git refuses one branch in two worktrees: the developer checks a feature or ticket branch out in the checkout only once its worktree is removed.
