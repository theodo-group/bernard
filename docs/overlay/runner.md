# Runner

The runner is where `bernard run` runs each step: in a git worktree on your machine, or in a Coder workspace. Start with your machine: it needs nothing else.

**I want to…**

- [run on my machine](#run-on-my-machine)
- [run in Coder workspaces](coder.md)
- [limit the workspaces that run at once](#limit-the-workspaces-that-run-at-once)
- [keep a step alive when the run stops](#keep-a-step-alive-when-the-run-stops)
- [follow a run](#where-a-run-goes-on)

## Run on my machine

In `.factory/factory.config.ts`:

```ts
adapters: {
  runner: {
    type: 'local',
    worktree: { copy: ['.env'], setup: 'pnpm install --frozen-lockfile' },
  },
},
```

**Check it worked:** `bernard run my-feature` starts the feature, and `bernard attach my-feature` shows its steps.

The feature and each ticket get a git worktree of their own, on their own branch, under `<scratch>/worktrees/`. Your checkout is left as it is.

| Field | Default | Meaning |
|---|---|---|
| `worktree.copy` | none | Globs of the git-ignored files to copy into each new worktree, such as `.env`. |
| `worktree.setup` | none | A shell command run in each worktree before its first step. It must be safe to run twice. |
| `supervisor` | `'none'` | What keeps each step running: [below](#keep-a-step-alive-when-the-run-stops). |
| `maxWorkspaces` | `6` | The most worktrees your runs on this project hold at once, at least 2: [below](#limit-the-workspaces-that-run-at-once). |

> [!WARNING]
> Nothing isolates the sessions from your machine, and worktrees in parallel share its local services. Keep them apart with `worktree.setup`, such as one database per worktree, as the [demo](../../demo/README.md) does.

<details>
<summary>When <code>worktree.setup</code> runs, and what it sees</summary>

- It runs after the copies: it installs the dependencies, or makes a database.
- A resumed run runs it again in the worktrees it reuses, before the first step it starts there.
- It runs only as a step starts, once the steps a stopped run left there are stopped. It never runs to read a record, to rejoin a step, which may still work there under `tmux`, or to check its write scope.
- A failed setup keeps the worktree, with its work: the next attempt runs it again.
- It gets the machine's basic variables (`PATH`, `HOME`, `SSH_AUTH_SOCK`…) and the forges' sign-in (`GH_TOKEN`, `GITLAB_TOKEN`…), not the factory's environment.

</details>

<details>
<summary>What the runner copies, refuses and starts from</summary>

- A worktree only has the files its branch tracks: `worktree.copy` adds the ones git ignores, and never copies a tracked file.
- The runner refuses to start unless git ignores `paths.scratch`, and without a `timeout` that takes `-s` and `-k`: on macOS before 26, `brew install coreutils`.
- It fails a feature when neither the checkout nor its remote has the pipeline's `baseBranch`.
- The base is taken from the remote when that is ahead of the checkout's.

</details>

## Run in Coder workspaces

Each ticket gets a [Coder](https://coder.com/) workspace of its own, on a Coder your team shares or on one that Bernard starts on your machine. It has its own page: [Coder](coder.md).

## Limit the workspaces that run at once

Your runs on a project hold at most `maxWorkspaces` workspaces at once, features' and tickets' together, across all your features ([ADR-0083](../adr/0083-how-many-workspaces-run-at-once-and-where-the-rest-queue.md)):

- worktrees on `local`, workspaces of the template on `coder`;
- one that finds no free slot queues, and starts once one frees.

To set it for your machine alone, in `.factory/factory.local.ts`:

```ts
adapters: { runner: { type: 'local', maxWorkspaces: 4 } },
```

**Check it worked:** `bernard status my-feature` shows a ticket beyond the limit as `queued for a workspace slot, place 1`, and `pnpm demo:queue` shows it on the [demo](../../demo/README.md).

What past runs on one local Coder measured, per step (293 attempts, medians):

| Workspace | Phase | Peak memory | CPU |
|---|---|---|---|
| Feature | plan, tickets | ~275 MB | 0.1 to 0.2 core |
| Feature | final tests, CI fixes | 1.5 to 2.4 GB | 1.0 to 1.7 cores |
| Ticket | implement, validate, code review | 2.2 to 2.4 GB | 0.9 to 1.5 cores |

**How to choose:** count 2.4 GB and a core and a half per busy workspace, then add one. A Docker with 8 GB holds about 3 busy tickets at their peak: `maxWorkspaces: 4` leaves 1 slot for tickets only. The default, 6, wants about 12 GB.

A third of the limit, rounded down and at least 1, is the ticket reserve: a feature's workspace starts only while the features would hold no more than the rest, so features never fill the limit and wait on each other's tickets.

| `maxWorkspaces` | Ticket reserve | 1 feature runs | Features at once, before the next queues |
|---|---|---|---|
| `2` | 1 | 1 ticket | 1 |
| `4` | 1 | 3 tickets | 3 |
| `6` (default) | 2 | 5 tickets | 4, with 2 tickets between them |

<details>
<summary>What takes a slot, and when it frees</summary>

- A workspace takes its slot just before it is created or started for a step, and frees it once it is stopped or deleted. A step rejoined in a worktree takes its slot without queuing.
- On `local`, a ticket parked on a human frees its slot, and queues again once answered. A slot is a file under `<scratch>/slots/`, tied to the process that holds it: a dead process frees it.
- On `coder`, the count is `coder list`: your workspaces of the template that are `pending`, `starting` or `running`. A stopped workspace holds none, so a ticket stopped on a human queues again once answered. A ticket or feature workspace already running takes no new slot.
- A queued ticket waits inside its feature's run, before its step's attempt starts: the wait counts neither as silence (`maxSilence`) nor as a failure or a crash. Within one run, the first queued starts first.

</details>

<details>
<summary>What a queued launch and a queued ticket show</summary>

- `bernard run` and `bernard resume` wait at the terminal while the features hold their share, and print `queued: place N of M`. Ctrl+C, or closing the terminal, drops the launch and prints `launch dropped: not started`.
- Launches from one checkout take turns through `<scratch>/launch.lock`, so two of them never both take the features' last slot.
- The viewer holds its own launches the same way, each with its place on its page. Closing `bernard view` drops those whose run session has not started.
- The run's progress says `<workspace> is queued for a workspace slot: place N of M`, then `<workspace> took a workspace slot`.
- `bernard status` counts the queued tickets, `1 queued`, beside the waiting ones, and the viewer shows a queued ticket with a dashed ring, its place in its tooltip.
- For a run hosted in a Coder workspace, `bernard status` reads no queue: a queued ticket shows as in progress there ([Coder](coder.md)).

</details>

<details>
<summary>Where the limit can go one over, and which limit a hosted run uses</summary>

- On `coder`, two runs that read the last free slot at once both take it, and go one over the limit: an accepted race. Between features on Coder, no order is kept: each run tries again on its own, every 5 s.
- Launches from one checkout take turns, on either runner, so features never fill the reserve that way.
- `.factory/factory.local.ts` does not reach a run hosted in a Coder workspace. `bernard run` and `bernard resume` hand it the limit they read in `BERNARD_MAX_WORKSPACES`, as they hand `BERNARD_STARTED_BY`.
- A run reads `BERNARD_MAX_WORKSPACES` from its environment, unless `.factory/factory.local.ts` sets `maxWorkspaces`. A value that is not a whole number is refused.

</details>

## Keep a step alive when the run stops

By default, a step stops with its run. Set `supervisor: 'tmux'`, on either runner, and the step outlives it:

| `supervisor` | A step runs | On `bernard resume` |
|---|---|---|
| `'none'` (default) | attached to the run: nothing to install | runs again, as a crash, once what is left of it is stopped |
| `'tmux'` | detached, in a `tmux` session of its working copy | is rejoined: followed while it runs, or its outcome read |

To set it for your machine alone, use `.factory/factory.local.ts`: `adapters: { runner: { type: 'local', supervisor: 'tmux' } }`.

<details>
<summary>When <code>tmux</code> is missing</summary>

- On `local`, the run session is then a process of its own, not a `tmux` session.
- At a terminal, `bernard run` and `bernard resume` offer to install it with the machine's package manager (`brew`, `apt-get` or `dnf`), to run the steps attached this time, or to stop asking: once confirmed, that writes `supervisor: 'none'` into `.factory/factory.local.ts`, which the next command reads. If that file exists, you add the line yourself.
- Without a terminal, such as a run the viewer starts, the steps run attached, with one warning in the progress that names the install and `supervisor: 'none'`.
- A Coder workspace whose image lacks `tmux` runs its steps attached, with one warning per run that names it: add `tmux` to the image's Dockerfile.
- A step `tmux` ran before it went away can neither be followed nor stopped. `bernard resume` asks whether to install `tmux` and rejoin it, to restart it attached, which runs it twice if the old one still runs, or to cancel. The viewer offers the same three choices.
- Without a terminal, that resume refuses, changing nothing, until `bernard resume --restart-attached`.

</details>

<details>
<summary>What a resumed run shows</summary>

- Whatever the supervisor, a step that ended while no run followed it is read from its step folder on resume.
- Its progress line names its supervisor, `supervisor tmux`, and `rejoined #1` for a step a resumed run picked up. The viewer shows both on the attempt.

</details>

## Where a run goes on

`bernard run` and `bernard resume` check the setup, start the feature's run session and return: the run outlives your terminal. Follow it from any other:

```sh
bernard attach my-feature   # follows the run's output; exits 0 when done, 1 when it stalls
bernard status my-feature   # where its tickets stand, and the command that answers a wait
```

Ctrl+C leaves `bernard attach` only: the run goes on. `--foreground` drives the run in your terminal instead, without `tmux`.

The runner picks where the orchestrator runs, never a field of the overlay:

| Runner | Where the run goes on | Its run session |
|---|---|---|
| `local` | your checkout | a process of its own; with `supervisor: 'tmux'`, the `tmux` session `run-<feature>` |
| `coder` | the feature's workspace, `<feature>-plan` | the `tmux` session `run-<feature>`: the image must ship `tmux` |

**A variable is missing in the workspace?** Forward it from your environment: `bernard run my-feature --forward CLAUDE_CODE_OAUTH_TOKEN`. Repeat the flag for each variable.

<details>
<summary>Which credentials the run uses, and when a start is refused</summary>

- On `local`, your environment, and the harness's login at the terminal.
- On `local`, Claude Code can run on Google Vertex AI instead of a token: [Run on Google Vertex AI](../overlay.md#run-on-google-vertex-ai).
- On `coder`, the harness's login at the terminal, and the workspace's environment, which the template sets. Its owner's Coder session is among them: the run creates the tickets' workspaces with it.
- A forwarded variable wins over the working copy's own. The orchestrator refuses to start without a variable it needs, naming it and `--forward`.
- `bernard run` and `bernard resume` forward `BERNARD_STARTED_BY` themselves, your git `user.name`, then `USER`, then `unknown`: the run's `run.json` names you as `startedBy`, not the workspace's git identity. `--forward BERNARD_STARTED_BY` is refused.
- On `coder`, a feature's workspace without `tmux` is refused at the start, naming it.
- A second `bernard run` or `bernard resume` of the feature is refused while its run session drives it.
- The feature's workspace is created first, and started again when stopped. The orchestrator exits on each human wait, and the workspace stops 30 min later, as _When the feature's workspace is stopped or deleted_ below says.

</details>

<details>
<summary>What <code>status</code>, <code>resume</code> and <code>view</code> list</summary>

- `bernard status` asks the run session of a feature whose step runs whether it still drives it: a live one shows `running, process <pid>` and its step in progress.
- Without a feature, `bernard status` lists the 10 most recently active, and `bernard resume` offers the 20 most recently active: name an older one to resume it.
- `bernard status` lists a feature an older Bernard ran, on a pipeline this version cannot resume, as `DONE` or `unfinished`, and says so. `bernard resume` refuses it, with the way to go on ([records](records.md#upgrade-with-records-of-an-older-version)).
- `bernard status` lists a feature whose records do not parse or do not replay as `<feature>  unreadable: <why>`, whatever its last activity when they do not parse. `bernard resume` leaves those out, and names them when no other feature is left to resume.
- On Coder, `bernard view` copies the runs of the feature workspaces every 2 seconds, and shows them beside the local ones. With a local Coder, it starts the Coder first. A workspace whose agent is disconnected is skipped, with one warning that says how to restart it.

</details>

<details>
<summary>When the feature's workspace is stopped or deleted</summary>

Once the feature is delivered ([IDR](../idr/telemetry-and-viewer.md#the-coder-workspace-of-a-delivered-run)):

- On `coder` with the telemetry `branch`, the run archives its trace and exits, then a detached process runs `coder delete <feature>-plan --yes`. If the archive fails, the workspace stays.
- On `coder` with the telemetry `jsonl` only, the workspace stays, and the run says how to delete it: `coder delete <feature>-plan --yes`.
- If a record was committed but not pushed, the workspace stays, whatever the telemetry: push the records from it before you delete it.
- With `--foreground` outside the workspace, it is deleted at once.

Once a run ends undone, `stalled`, `failed` or interrupted ([ADR-0082](../adr/0082-what-a-run-that-ends-undone-leaves-running.md)):

- On `coder`, the run writes `run.end`, archives its trace and exits, then a detached process waits 30 min and runs `coder stop <feature>-plan --yes`: the workspace keeps its disk and its branch, and the trace when the archive failed or the telemetry is `jsonl` only. It never deletes it.
- The ticket workspaces the run still holds are stopped too, at once.
- An answer given within these 30 min, with `bernard resume` or in the viewer, goes on without a restart. When that run ends undone too, the 30 min start over.
- Once the workspace is stopped, `bernard view` goes on listing the run stalled, with the step it waits on, from its last copy.
- A run started on the feature in the meantime keeps its workspace running: the stop checks the feature's lock first. A run that takes the feature between that check and the stop is stopped with it, a race left as it is.
- A later answer starts the workspace again before the run goes on: 22 to 114 s on a local Coder.
- With `--foreground` outside the workspace, it is stopped at once.
- The `local` runner stops nothing: a worktree holds nothing but its files.

</details>

<details>
<summary>When the records cannot be pushed</summary>

- With the [`branch` store](records.md#keep-the-records-on-a-branch), the records are pushed in the background, from a clone on the run's machine. A push that fails does not stop the run, which says so when it ends.
- The lines stay in that clone, as long as its machine or workspace does. A resume there reads them, and pushes them with the next line it records.
- Another machine sees only what was pushed.

</details>

## Change the base branch

The work starts from the pipeline's `baseBranch`, `main` by default. Set it in `.factory/pipelines.ts`:

```ts
definePipelines({ pipelines: { default: { baseBranch: 'develop' } } })
```

A new kind of runner is a new adapter in the factory ([IDR](../idr/ports-and-adapters.md#where-an-adapter-lives)).
