# Branches and pull requests

Which branches a feature works on, who names and creates them, what a request says of them, and what the factory asks of the forge.

- **A project configures the names in**: [Name the branches](../overlay.md#name-the-branches).
- **Where a ticket's pull request goes**: [The pull request mode](../overlay/pipeline.md#the-pull-request-mode).
- **The forges, and the two commands that deliver**: the [Forge guide](../overlay/forge.md) and [Steps and endings](steps-and-endings.md).

## The names

- One module of the contracts renders every name from the overlay's templates. No other code writes a branch name, and every pattern derived from a template is a prefix (ADR-0077).
- The orchestrator plans the branches and each request carries them. A runner adapter does not know that tickets stack (ADR-0022).
- A feature has one branch. It is unnamed until the first passed step of the feature that returns a `slug`, and the later slugs are ignored (ADR-0029).
- A `slug` is at most five kebab-case words. That of a `failed` or `blocked` result is ignored.
- A branch named before the run keeps its name: the run reads its slug from the feature's working copy and writes it in the `start` line of the record.
- A branch that adds only a number to the feature's prefix is never the feature's: `feat/nightly-2` is the unnamed branch of the feature `nightly-2`.
- A record holds slugs, and no name of a feature or ticket branch.

## What a request says

| Step of | `branch` | `baseBranch` |
| --- | --- | --- |
| The upstream, the downstream | the feature branch | the pipeline's `baseBranch` |
| A stacked ticket | its ticket branch | the branch of the ticket it stacks on |
| An unstacked ticket, `per-feature` | its ticket branch | the feature branch |
| An unstacked ticket, `per-ticket` | its ticket branch | the pipeline's `baseBranch` |

- A ticket's request also carries `featureBranch`, `featureBase`, which is the pipeline's `baseBranch`, and `perTicket: true` in that mode.
- A ticket's base is settled when it starts, from the tickets merged by then, and stays for its whole graph. The factory never rebases a stacked ticket nor retargets its pull request: the forge may, when the blocker's branch is deleted.
- When a ticket may stack is in [Pipeline graph](pipeline-graph.md#the-tickets-and-their-graphs).

## Creating a branch

- The runner creates the branch with the working copy. Upstream and downstream steps work in the feature's, the steps of a ticket in its own.
- A feature branch starts from the pipeline's `baseBranch`: the remote's with `coder`, and with `local` the checkout's, unless the remote's is ahead.
- The `local` runner refuses a feature when neither has that branch.
- A feature branch that exists is reused, one that only the remote has included. A working copy prepared with no slug known fails when several named branches match the feature.
- A ticket branch that exists is reused: with the `local` runner the checkout's, else the remote's, and with `coder` the remote's.
- A ticket's working copy whose branch lacks the feature's folder gets that folder, without `.pipeline/`, as untracked files its git excludes, so its pull request holds none (ADR-0051).

## Publishing the feature branch

- When a step of the feature passes or a human completes it, the runner commits the feature's folder and nothing else, names the branch if it can, and pushes it. A failed step's files stay uncommitted until the next step that passes.
- An unnamed branch has no upstream until that push: a run that stops before its first step is done leaves nothing on the remote (ADR-0029).
- The runner publishes and resets only from the feature's branch or one of its tickets', never from a branch a session checked out.

## Deleting a branch

- Once a ticket landed, the runner deletes its branch, here and on the remote. A ticket that ends otherwise keeps its own.
- The factory never deletes a feature branch. `--fresh` resets it to its base under the same name, as deleting it would close the pull requests that target it (ADR-0029).

## The forge

- Everything asked of a forge goes through one port, `Forge`, with an adapter per forge. A config with no `adapters.forge` is refused (ADR-0027).
- The port finds, creates and updates a pull request, takes it out of draft, and reads its description, its conflicts, its checks, their logs, a commit's checks and the unresolved threads.
- The steps reach it through `bernard merge` and `bernard ready-for-review`. `bernard maintenance scope` reads the unresolved threads.
- `bernard merge`, `ready-for-review` and `pull` refuse a detached HEAD, the target branch and `main`.
- No code watches the forge. A merge is known from a ticket that ends on `merge`, or from a human's `pr.merged` at a gate. How the merge of a ticket that ends on `ready-for-review` is learned is left open by ADR-0056.

## Where it lives

- `packages/contracts/src/config/branch-naming.ts` and `branch-checks.ts`: the names, and the templates refused.
- `packages/orchestrator/src/feature/branch.ts` and `packages/orchestrator/src/step/request.ts`: the slug, a ticket's base, the branches of a request.
- `packages/orchestrator/src/feature/delivery.ts`: which ticket stacks on which.
- `packages/cli/src/adapters/local/branches.ts` and `packages/cli/src/adapters/coder/workspace-branch.ts`: creating a branch.
- `packages/cli/src/runners/feature-documents.ts` and `push-scripts.ts`: publishing the feature branch.
- `packages/cli/src/runners/branches.ts`: resetting and deleting.
- `packages/cli/src/runners/branch-scripts.ts`: the feature's documents in a ticket's working copy.
- `packages/cli/src/forges/forge.ts`: the port. Its adapters are in `packages/cli/src/adapters/`.
- `packages/cli/src/delivery/delivery-git.ts`: the git half of the delivery commands.

## Decisions

- [ADR-0022](../adr/0022-who-names-the-branches.md): the orchestrator plans the branches, and every request carries them.
- [ADR-0027](../adr/0027-which-forge-a-project-is-on.md): the forge is a required setting, behind a port.
- [ADR-0029](../adr/0029-the-branch-a-feature-works-on.md): a feature has a branch of its own, named by its first step.
- [ADR-0051](../adr/0051-where-a-tickets-pull-request-goes.md): a setting sends the tickets' pull requests to the base branch.
- [ADR-0077](../adr/0077-who-names-the-branches-again.md): a template per kind of branch, ending on its placeholder.
