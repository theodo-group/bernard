# Steps and endings

How an attempt is numbered, how a command step and a parallel step run, how many workspaces run at once, how a ticket, a feature and a run end, and what the core's `merge` and `ready-for-review` do.

- **A project configures it in**: [Steps](../overlay/steps.md), [Runner](../overlay/runner.md#where-a-run-goes-on) and [its workspace limit](../overlay/runner.md#limit-the-workspaces-that-run-at-once), [Segments](../overlay/segments.md), [How a graph ends](../overlay/pipeline.md#how-a-graph-ends) and [Forge](../overlay/forge.md), which hold the fields, the exit codes and the green rule.
- **Its words**: [Pipeline](../glossary/pipeline.md) and [Work units](../glossary/work-units.md).

## Attempts

- The number of an attempt comes from `nextAttempt` and `currentAttempt` of `step/history.ts` only: the next one counts the step's attempts for the context's ticket, plus one. The request carries it, and the runner never computes it.

## Command steps

- A `result.json` left by an earlier attempt never counts, and none is committed: only its `handoff` is, redacted, as `handoff.json`.
- `124` and `137`, the timeout's own exits, are crashes too: a command that exits with `124` itself counts as timed out.
- A `tickets` step that is a command hands the tickets in `handoff.tickets`: a malformed list is a crash.
- The trace's `step.end` carries the `exitCode`.
- `pnpm lint` refuses a script of a `.factory/scripts/` without its executable bit, and runs shellcheck on the shell ones.

## Parallel steps

- A lane that blocks or asks a question waits for the human, and the join waits for the lane. A human `block` parks the parallel step whole.
- A lane with no crash left fails: it does not park.
- A change request on a gate that is a lane fails the lane, and its feedback goes to the step the join routes to.
- Neither a parallel step nor a lane leads to `DONE`: the ending is a step of its own, after the join.
- Two scopes overlap once one meets a wildcard, or ends, before their folders differ.
- A write outside every lane's scope fails each lane whose session ran since the last check: nothing tells which one wrote it.
- When no lane has a scope, nothing is checked: a lane with no scope is read-only only beside one that has a scope.
- The trace marks an attempt of a lane with `bernard.step.lane_of`, the name of its parallel step.

## How many workspaces run at once

- `canStart` is the one rule: nothing starts at `total >= limit`; a ticket starts on any free slot, a feature only while `features + 1 <= limit - reserve`, with `reserve = max(1, floor(limit / 3))` (ADR-0083). The minimum limit, 2, leaves one slot to each.
- The limit is `maxWorkspaces` of the config, or `BERNARD_MAX_WORKSPACES` of the run's environment when `.factory/factory.local.*` does not set it. `bernard run` and `bernard resume` forward it to the run session, so a run hosted on Coder never reads the machine's local file (ADR-0083).
- The runner takes the slot as it places a step, before the attempt and its silence clock start: a wait is never silence, a failure or a crash, and the attempt number does not move.
- The local runner takes a slot for a step only, never to read a record or check a scope; a rejoin keeps the worktree's slot without queuing. `park`, `discard` and the worktree's removal free it.
- The Coder runner takes none for a workspace `coder list` shows `pending`, `starting` or `running`, which already counts. `stopWorkspace`, `deleteWorkspace`, `discard` and a failed `ensureWorkspace` free it.
- The local count is the live claims `<scratch>/slots/<kind>.<name>.lock`, each a lock of its holder's pid. The Coder count is the person's workspaces of the template that hold a slot, plus the slots the process took and `coder list` does not show yet; a workspace is a feature's by its name.
- Within one process, waiters are served first in, first out, each polled every 5 s. A wait tells its place once and again only when it moves; three counts that fail in a row fail every waiter.
- A queued runner emits `environment` `queue` with its `place` and `of`, then `unqueue` once it takes the slot, with `error` when it gave up. The run traces the actor `queued` with its place while it is `running` in its machine; `standing` turns a queued actor no process drives into `left`. The trace's `queued` state and its fields are optional, so a trace without them still reads (ADR-0075).
- A claim queued when the run stops leaves the queue and ends its git turn, so the run parks the working copy at once. The step that waited on it never settles, as no step settles once the run stops.
- A launch queues as a file `<scratch>/launches/<time>-<pid>-<n>.lock`; only the first in name order takes `<scratch>/launch.lock`, checks `canStart` for a feature, and, on the local runner, hands its claim to the run session's pid, which adopts it. On Coder, a launch whose feature workspace already holds a slot takes it at once.
- Aborting a queued launch, `SIGINT` or `SIGHUP` at a terminal or the viewer's close, throws `LaunchDroppedError`, `launch dropped: not started`, and leaves no claim.
- Two runs on Coder that read the last free slot at once may go one over the limit: an accepted race (ADR-0083). Launches from one checkout never race for a feature slot.

## How a ticket and a feature end

- A call is an ending by the name of its segment, so a project that replaces the segment keeps the ending. `report` is one by the name of the agent step, whatever its prompt.
- A ticket that ends on `merge` counts as merged at `DONE`, but its dependents and the downstream wait for its `landed` line in the feature's record.
- `bernard status` names such a ticket, done but not landed yet, among those its dependents wait for.
- A blocked feature starts no downstream, even once every ticket is done, until a `retry` of the feature.
- A ticket that ends on `merge` never stacks: it would land commits no one reviewed. The run reports it and does not start it.

## What a run that ends undone leaves running

- A run that ends `done` releases the feature's working copy; one that ends `stalled`, `failed` or `interrupted` parks it with `Runner.parkFeature`, which never deletes (ADR-0082).
- The order is: `run.end` written, the trace archived, then the stops (ADR-0082). `drive` parks after the archive; `session` does the same in its failure path and, on `SIGINT` and `SIGTERM`, in `trapSignals`, after the archive and within a 30 s ceiling.
- A failed archive, or the `jsonl` telemetry alone, still stops, with a warning: the trace stays on the stopped disk.
- On Coder, the ticket workspaces the run holds are stopped before the run exits, and so is the feature's own when the run is driven from outside it. Only the feature's own, when the run is driven from inside it, is stopped after the exit, by the detached waiter once the run's pid is gone.
- The waiter sleeps 30 min, so that an answer given in the meantime finds the workspace running (ADR-0082). The viewer's last copy holds `run.end` by then.
- Each waiter writes its pid in `<scratch>/park-<workspace>.pid`. One that wakes to another's pid stops nothing: a later run ended undone, and its waiter waits its own 30 min.
- It then reads the pid in `<scratch>/locks/<feature>.lock`: a live holder leaves the workspace running. A run that takes the feature between that check and `coder stop` is stopped with it: an accepted race.
- A workspace where a step of the `tmux` supervisor still runs stays running, as a resumed run follows that step.
- A runner parks once per run: a stalled run that then throws, or a signal after a stall, spawns one waiter. A run released `done` parks nothing.
- `bernard block` parks nothing, and the local runner's `parkFeature` does nothing.
- A run that fails before its runner exists, or one killed with `SIGKILL`, stops nothing.
- `bernard resume`, the viewer's answer included, goes on in a workspace still running, and starts a stopped one before the run goes on from its records.

## What prepares a branch

- One prompt, `prepare`, serves the `prepare` step of `merge` and of `sync`, and the `describe` step of `ready-for-review`.
- Only their handoffs differ: the one of `describe` also holds the `description` of the pull request.
- What is specific to one pipeline is a param of the prompt, which only that pipeline passes, such as `optimise`.

## What `bernard merge` and `bernard ready-for-review` do

- They refuse a detached `HEAD`, the target itself and `main`, as a wrong usage.
- They are blocked when the remote or the forge cannot be reached or refuses, and when a merge fails without a conflict.
- A process that runs in a ticket's worktree, an agent's included, never fetches into `refs/remotes/origin/*`: the worktrees share those refs, and two fetches that update one collide on its lock. It fetches the branch it needs with `--refmap=` and reads the commit from `FETCH_HEAD`, which each worktree has to itself.
- Its pushes still move those refs. One that loses the lock of a ref there lands all the same.
- The 9 minutes of the green rule run from the command's start, its retries included.
- A forge's adapter maps its states to `passed`, `failed`, `pending` and `approval`. GitHub's skipped and neutral checks pass. Azure DevOps has no state for a build that waits on a person: it stays `pending`.
- A red CI reaches `ci-fix` as `handoff.failedChecks`, one `{ name, state, link }` per check, the state in the forge's own word.
- `bernard merge` passes with no push when the target holds the branch's commits already, or the same files, as after a squash.
- `bernard ready-for-review` only updates a pull request of the signed-in user.
- It takes an open draft out of draft last, once the checks are green and nothing conflicts: a run that fails or is blocked leaves it a draft.
- Its step is named `publish`, as a step cannot share the name of its segment's exit.

## Where it lives

- `packages/orchestrator/src/step/history.ts`: the number of an attempt.
- `packages/cli/src/runners/attempt.ts`: the runner's `Attempt`, its `CommandAttempt` and `AgentAttempt`.
- `packages/cli/src/runners/command-attempt.ts` and `packages/orchestrator/src/session/command-step.ts`: how a command runs, and what its result means.
- `packages/orchestrator/src/graph/parallel-node.ts` and `packages/orchestrator/src/session/write-scope.ts`: the lanes, their join and their scope check.
- `packages/contracts/src/pipeline/lane-problems.ts` and `ending.ts`: what the config load refuses.
- `packages/orchestrator/src/feature/feature.ts`: when a dependent and the downstream start.
- `packages/contracts/src/pipeline/default-segments.ts` and `core/prompts/prepare.ts`: the core's segments, and the prompt they share.
- `packages/cli/src/delivery/merge.ts`, `ready-for-review.ts` and `green-checks.ts`: the two commands.
- `packages/cli/src/session/drive.ts`, `session.ts` and `trap-signals.ts`: when a run that ends undone parks its working copies.
- `packages/cli/src/adapters/coder/runner.ts` and `host-release.ts`: the stops, and the detached waiter with its checks.
- `packages/cli/src/runners/working-copy/workspace-slots.ts`: `canStart`, the reserve, the in-process queue and its events.
- `packages/cli/src/adapters/local/workspace-slots.ts` and `packages/cli/src/adapters/coder/workspace/slots.ts`: the two counts; `local/runner.ts` and `coder/runner.ts`: where a slot is taken and freed.
- `packages/cli/src/runners/working-copy/launch-queue.ts` and `packages/cli/src/run/launch.ts`: the queue of launches, the drop, and the forwarded limit.
- `packages/cli/src/config.ts`: `BERNARD_MAX_WORKSPACES`; `packages/cli/src/run/inspector.ts` and `packages/orchestrator/src/status/status.ts`: the `queued` state.

## Decisions

- [ADR-0036](../adr/0036-what-the-cores-merge-and-ready-for-review-do.md): each ending is a skill, a command and a fix.
- [ADR-0052](../adr/0052-what-a-command-step-is.md): a command step is a shell command or a script.
- [ADR-0056](../adr/0056-how-a-ticket-ends.md): the last step says how a ticket and a feature end.
- [ADR-0066](../adr/0066-a-parallel-step-runs-its-lanes-at-once.md): steps that run together are the lanes of a parallel step.
- [ADR-0082](../adr/0082-what-a-run-that-ends-undone-leaves-running.md): a run that ends undone stops its workspaces, its feature's own after a wait, and never deletes them.
- [ADR-0083](../adr/0083-how-many-workspaces-run-at-once-and-where-the-rest-queue.md): one workspace limit with a reserve for tickets, and the runner's queue.
