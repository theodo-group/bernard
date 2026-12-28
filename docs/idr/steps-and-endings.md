# Steps and endings

How an attempt is numbered, how a command step and a parallel step run, how a ticket, a feature and a run end, and what the core's `merge` and `ready-for-review` do.

- **A project configures it in**: [Steps](../overlay/steps.md), [Runner](../overlay/runner.md#where-a-run-goes-on), [Segments](../overlay/segments.md), [How a graph ends](../overlay/pipeline.md#how-a-graph-ends) and [Forge](../overlay/forge.md), which hold the fields, the exit codes and the green rule.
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
- Two scopes overlap once one meets a wildcard before their folders differ.
- A write outside every lane's scope fails each lane whose session ran since the last check: nothing tells which one wrote it.
- When no lane has a scope, nothing is checked: a lane with no scope is read-only only beside one that has a scope.
- The trace marks an attempt of a lane with `bernard.step.lane_of`, the name of its parallel step.

## How a ticket and a feature end

- A call is an ending by the name of its segment, so a project that replaces the segment keeps the ending. `report` is one by the name of the agent step, whatever its prompt.
- A ticket that ends on `merge` counts as merged at `DONE`, but its dependents and the downstream wait for its `landed` line in the feature's record.
- `bernard status` names such a ticket, done but not landed yet, among those its dependents wait for.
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
- What only one pipeline needs of `prepare` is a param, which that pipeline's call passes through its `prompts`: the prompt of the others never mentions it. The `optimise` pipeline passes `optimise: true` to its `merge` and `ready-for-review` calls, for the commit and the description of the analysis.
- A project that replaced the `prepare` or `describe` step, or its prompt, keeps its own in the `optimise` pipeline.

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
- `packages/orchestrator/src/graph/parallel-node.ts` and `write-scope.ts`: the lanes, their join and their scope check.
- `packages/contracts/src/pipeline/lane-problems.ts` and `ending.ts`: what the config load refuses.
- `packages/orchestrator/src/feature/feature.ts`: when a dependent and the downstream start.
- `packages/contracts/src/pipeline/default-segments.ts` and `core/prompts/prepare.ts`: the core's segments, and the prompt they share.
- `packages/cli/src/delivery/merge.ts`, `ready-for-review.ts` and `green-checks.ts`: the two commands.
- `packages/cli/src/session/drive.ts`, `session.ts` and `trap-signals.ts`: when a run that ends undone parks its working copies.
- `packages/cli/src/adapters/coder/runner.ts` and `host-release.ts`: the stops, and the detached waiter with its checks.

## Decisions

- [ADR-0036](../adr/0036-what-the-cores-merge-and-ready-for-review-do.md): each ending is a skill, a command and a fix.
- [ADR-0052](../adr/0052-what-a-command-step-is.md): a command step is a shell command or a script.
- [ADR-0056](../adr/0056-how-a-ticket-ends.md): the last step says how a ticket and a feature end.
- [ADR-0066](../adr/0066-a-parallel-step-runs-its-lanes-at-once.md): steps that run together are the lanes of a parallel step.
- [ADR-0082](../adr/0082-what-a-run-that-ends-undone-leaves-running.md): a run that ends undone stops its workspaces, its feature's own after a wait, and never deletes them.
