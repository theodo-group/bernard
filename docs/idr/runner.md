# Runner

Where the orchestrator and each step run, what keeps them running, how a resumed run finds a step again, and what becomes of a working copy.

- **A project configures it in**: [Runner](../overlay/runner.md) and [Coder](../overlay/coder.md), which hold the fields and what a user sees.
- **Its words**: [Pipeline](../glossary/pipeline.md).

## The working copies

- The runner port has two adapters, `local` (git worktrees of the checkout) and `coder` (workspaces) (ADR-0030).
- The feature has a working copy on its branch, and each ticket in flight one on its own.
- Both are one git runner over `Place`: checkpoints, restores, handoffs and the packing of a record's files are the same bash scripts.
- Its git scripts run one at a time in a working copy, each under a `timeout`, 5 minutes by default. Step sessions take no turn.

## The local runner

- A worktree is `<paths.scratch>/worktrees/<feature>`, or `<feature>-<ticket>`. A ticket id that would leave the folder is refused.
- Sessions, `worktree.setup` and the runner's scripts get the machine's variables and the forges' sign-in, and `.factory/node_modules/.bin` first on `PATH`.
- A session also gets [its harness's credentials](harness-credentials.md#what-reaches-the-sessions). No other variable of the factory reaches any of them.
- Nothing else of the runner isolates a step from the machine (ADR-0030).
- `worktree.setup` runs only as a step is about to start, never to read a record, rejoin a step or check a scope.

## Coder workspaces

- Workspaces are `<feature>-plan`, without a database, and `<feature>-<ticket>`, with one. A name is cut to Coder's 32 characters, from the feature's part.
- A missing one is created, a stopped one started, and one whose agent shut down restarted. To read a record, one is made only from a branch the remote has.
- The branches are read from the remote, where `local` reads them in the checkout.
- A reused workspace that is on another branch than expected is refused.
- A failed build is tried three times. A creation over 10 minutes, or an agent not ready in 5, stops the run.
- The [template's version](../overlay/coder.md#add-a-system-package-to-the-workspaces) is a hash of its folder's files, the project's Dockerfile or core's among them (ADR-0064).
- Only a local Coder takes a new version without asking, and updates an outdated workspace: once per run, and only as a step is about to start.
- A shared Coder gets the template only when it is missing or lacks a parameter, once a human allows it.

## The run session

`bernard run` and `bernard resume` check the lock, the runner, the credentials and any step left, then start the run as `--foreground --checked` (ADR-0047).

| Runner | `RunHost` keeps the run as |
|---|---|
| `local`, `supervisor: 'none'`, or `'tmux'` on a machine without it | a detached process under a `node -e` wrapper, by the same `bernard` (ADR-0068) |
| `local`, `supervisor: 'tmux'` | the `tmux` session `run-<feature>`, on the checkout's `bernard-run-<cksum>` server |
| `coder` | that `tmux` session in the feature's workspace, with its `.factory/` `bernard`, whatever the supervisor |

- `RunHost` starts the run, follows it, tells which process drives it and stops it, for the CLI and the viewer alike.
- The run's pid and exit code are written beside its progress log, as the `bernard` that started it may be gone.
- A start waits 60 s at most for the run to take the feature's [lock](records-and-resume.md#the-lock), and shows the log of a run that ended at once.
- A second start is refused while the lock is held, or while the run session's process lives.
- With `supervisor: 'none'`, a second start is also refused while the wrapper lives with no exit code written. The run counts as ended, with code 1, only once the process and the wrapper are both dead without one. A pid counts only for a process that started before its file was written.
- The forwarded variables win over the host's own. A `tmux` session gets them through a file only its owner reads, removed once read.
- On Coder, a call of the run host to the workspace gives up after 60 s, but the follow of `attach`, and names `coder restart <workspace> --yes`.

## Supervisors and step folders

- `adapters.runner.supervisor` names what runs each step of a working copy (ADR-0057):

| Supervisor | A step runs | Stopped by |
|---|---|---|
| `none` (default) | as a child of a shell the run holds open, named by a pid file in the git folder | killing its process tree |
| `tmux` | in `step-<step>-<attempt>`, on the working copy's `bernard-<cksum>` server, with no `tmux` config | `TERM` to its group, then `KILL` |

- Every agent and command step writes `<paths.scratch>/steps/<step>-<attempt>/`, git-excluded, whatever its supervisor.
- It holds `launch.sh`, `stream.jsonl`, `stderr` for a session, `exit` once ended, `checkpoint` for a scope, a command's `result.json`, a session's meter and usage, and `supervisor`.
- A crashed attempt's step folder is removed, unless the crash is found by a resume or is a handoff that could not be written.
- The runner follows both alike: it polls the folder, every 2 s at most, and copies the stream's new bytes.
- A step whose stream does not grow for `maxSilence`, or a command's `timeout` plus 60 s, is stopped. The machine's sleep does not count.
- A step's start first stops what both supervisors left in its working copy, but the attempts this run follows. Preparing a worktree stops them all.
- `SIGINT` or `SIGTERM` on the run starts and settles no more step, and stops the `none` ones within 10 s. A second signal exits at once.

## Rejoining a step

A resumed run reads the folder of a step the record leaves [without a result](records-and-resume.md#the-replay) (ADR-0057):

| The step folder | The step |
|---|---|
| is missing, or so is its working copy | runs again, as a crash |
| holds `exit` | is read, whatever ran it |
| is `none`'s, without `exit` | is stopped, and runs again as a crash |
| is `tmux`'s, and the working copy has no `tmux` any more | runs again as a crash, with a warning |
| is `tmux`'s, without `exit` | is followed. Ended without one, it runs again as a crash |

- With the `local` runner, a `tmux` step without `exit` on a machine that lost `tmux` is first put to the human: [what they see](../overlay/runner.md#keep-a-step-alive-when-the-run-stops).

## When tmux is missing

- On `local`, the run session is then a detached process, as with `supervisor: 'none'`. Each command looks for `tmux` again, so once it is installed, `attach` does not follow a run started without it.
- On `coder`, the run session is refused. `--foreground` starts none.
- A `local` run that reaches its steps without it runs them attached, with a warning. At a terminal, it first [offers to install it](../overlay/runner.md#keep-a-step-alive-when-the-run-stops).
- A Coder workspace without it runs its steps attached, with one warning per workspace and run (ADR-0057).

## What becomes of a working copy

| When | `local` | `coder` |
|---|---|---|
| A ticket waits on a human | kept | stopped |
| A ticket is `DONE`, and landed if it ends on `merge` | worktree removed | workspace deleted (ADR-0024) |
| The feature is delivered | worktree removed | the feature's [deleted](../overlay/runner.md#where-a-run-goes-on), at once or after the run, unless it still holds an unarchived trace or an unpushed record |
| The run ends undone | kept | [stopped](steps-and-endings.md#what-a-run-that-ends-undone-leaves-running) |
| `--fresh`, for each ticket started again | worktree and local branch removed | workspace deleted |

- A worktree with uncommitted work is not removed, but by `--fresh`. A release that fails is said, and the run goes on.
- A delivered feature keeps its branch, and so does a `DONE` ticket, unless it [landed](branches-and-pull-requests.md#deleting-a-branch).
- `--fresh` then resets the ticket's remote branch to its base instead of deleting it, so its pull request stays (ADR-0030).

## Where it lives

- `packages/cli/src/runners/runner.ts` and `run-host.ts`: the two ports.
- `packages/cli/src/runners/git/`: the git runner, `Place`, the turns and the rejoin.
- `packages/cli/src/adapters/local/`: worktrees, their setup, the sessions' environment and the run held by a process.
- `packages/cli/src/adapters/coder/`: workspaces, the template and the release of the feature's own.
- `packages/cli/src/runners/supervised-attempt.ts`, `supervisor.ts` and `none.ts`, and `packages/cli/src/adapters/tmux/`: step folders and supervisors.
- `packages/cli/src/runners/tmux-run-host.ts` and `packages/cli/src/run/session.ts`: the run session.
- `packages/cli/src/session/preflight.ts`, `left-attempts.ts` and `packages/cli/src/processes/trap-signals.ts`: before a start, and on a signal.
- `core/coder/template/`: the reference template.

## Decisions

- [ADR-0024](../adr/0024-what-a-delivered-workspace-leaves-behind.md): a workspace is deleted once its owner is delivered.
- [ADR-0030](../adr/0030-a-runner-without-coder.md): a local runner on git worktrees of the checkout.
- [ADR-0047](../adr/0047-where-the-orchestrator-runs.md): the orchestrator runs detached in the feature's working copy.
- [ADR-0057](../adr/0057-how-a-detached-step-is-found-again.md): a supervisor keeps each step, and a resumed run finds it from its folder.
- [ADR-0064](../adr/0064-where-a-workspaces-image-comes-from.md): a project supplies the image, and only a local Coder takes it by itself.
- [ADR-0068](../adr/0068-how-a-run-session-is-kept-alive.md): the supervisor keeps the run too, through the runner's host.
