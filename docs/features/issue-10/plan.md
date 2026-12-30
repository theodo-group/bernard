# Plan: cap the workspaces that run in parallel, and queue the rest (#10)

Slug: `workspace-limit-queue`

## Approach

One limit, `maxWorkspaces`, on the workspaces a person's runs hold at once on a project, with a reserve for tickets (ADR-0084, Proposed). The runner takes a **slot** just before it creates or starts a workspace and frees it when it stops or deletes it. The feature machine is untouched: it still starts every ready ticket, and a ticket whose runner finds no slot waits inside `prepare`.

Reserve = `max(1, floor(limit / 3))`. A feature's workspace starts or resumes only if the feature workspaces then holding slots number at most `limit - reserve` and a slot is free; a ticket's needs any free slot. With 6: 2 for tickets only, 1 feature can have 5 tickets, 4 features leave 2 tickets and the 5th feature queues.

## Changes

1. **Config** (`packages/contracts/src/config.ts`): `maxWorkspaces: z.number().int().min(2).default(6)` on the `coder` and `local` runners, with JSDoc (it is exposed to projects). `factory.local.ts` already merges over the config (`packages/cli/src/config.ts`): it overrides the field for one machine. Tests in `config.test.ts`: default 6, rejects 1 and 2.5.
2. **A slot port** (`packages/cli/src/runners/slots.ts`, new): `Slots` with `acquire(kind: 'feature' | 'ticket', { onQueued(place) , signal }) → release`, `held(): count`, and the pure rule `canStart({ limit, features, total, kind })`. First in, first out inside one process via a promise queue; a wait polls every few seconds and re-reads the count. Waiting is never counted as silence or a step failure: `prepare` is awaited before the step's clock starts (checked in `attempt.ts` / `step-run.ts`), and the wait emits a `queued` environment event so no step failure or crash is recorded; a queued attempt writes no `maxSilence` timer.
3. **Coder count** (`packages/cli/src/adapters/coder/slots.ts`, new, on `list.ts`): `listed` gains the template name; count the person's workspaces of the project's template whose status is `running` or `starting`, and classify feature workspaces by `workspaceName(feature, undefined)`. Take the slot in `createCoderRunner.prepare` before `ensureWorkspace`, free it by not counting once `stopWorkspace`/`deleteWorkspace` run (the list is the truth: no release bookkeeping beyond the local FIFO). A ticket workspace already running takes no new slot. The feature's own workspace hosting the run is already running when its run starts: it counts, and is not queued again. Accepted race: two runs may read the same last slot; documented.
4. **Local count** (`packages/cli/src/adapters/local/slots.ts`, new): a file per slot under `<scratch>/slots/` named for the workspace, holding `{ pid, since }`, using `takeFeature`/`holderOf` of `processes/lock.ts` (a dead process frees them). The count is the live files. `createLocalRunner` takes the slot in `prepare` and releases it in `removeWorktree`/`park` (a worktree has no CPU while no step runs, but a parked ticket's slot is freed on `park` explicitly, since its process lives on).
5. **Launch lock** (`packages/cli/src/commands/feature.ts` and the launch path): launches from one checkout take turns through a lock file (`<scratch>/locks/launch.lock`, same lock module), held while a feature's slot is acquired, so concurrent `bernard run`s never fill the reserve. A launch that finds no slot waits in the terminal and prints `queued: place N of M`; `bernard resume` the same. Ctrl-C or closing the terminal drops the launch and says `launch dropped: not started`. For a run hosted on Coder, the launch passes the limit through the run session's forwarded environment (`BERNARD_MAX_WORKSPACES`), as `BERNARD_STARTED_BY` is, so the hosted run does not read the machine's `factory.local.ts`.
6. **States**: `queued` added to `ActorView` in `packages/orchestrator/src/status/standing.ts` (`{ state: 'queued'; step; place? }`), emitted by `status.ts` when the runner reports an actor in the queue, and to the trace schema (`packages/contracts/src/record/trace.ts`) as an optional state, so traces without it still parse (ADR-0075). `standing()` leaves it alone. `bernard status` (`packages/cli/src/status.ts`) and the viewer show it apart from `running` and `waiting` (a queued launch in the viewer's runs list, held by the viewer process like its other launches, dropped with a message when the viewer closes). The tracker status mapping is unchanged: queued maps to nothing new.
7. **Docs**: ADR-0084; update the IDR `docs/idr/steps-and-endings.md` with the rules (setting, reserve, states, accepted race) via the `idr` skill in the implementing ticket; `docs/overlay/runner.md`: a section "Limit the workspaces that run at once" with the measured table and how to choose (a Docker with 8 GB holds about 3 busy tickets at 2.2-2.4 GB, so `maxWorkspaces: 4` leaves reserve 1), the Coder race, and that `factory.local.ts` does not reach a Coder-hosted run; `docs/glossary/pipeline.md` and `CONTEXT.md` terms: **Workspace limit**, **Slot**, **Ticket reserve**, **Queue**, **Queued**.

## Decisions

- **One limit with a reserve** over two limits: bounds load, cannot deadlock, a lone feature uses everything (ADR-0084).
- **Wait in the runner, not the feature machine**: one place covers first start, retry and resume, and the machine's graph is unchanged.
- **Local count by claim files, Coder count by `coder list`**: no server (ADR-0047). Race accepted on Coder, avoided per checkout by the launch lock.
- **A queued ticket's wait is not silence nor a failure**: it happens in `prepare`, before the step's attempt clock and failure counting begin.
- **Minimum 2**: the reserve needs one ticket slot plus one feature slot.
- **Warm workspace of #116** takes a slot like any other; nothing special here.
- **Later (load budget)** is out of scope: slot weight stays 1.

## Acceptance criteria

1. Config: `config.test.ts` (default 6, minimum 2, both runners, `factory.local.ts` override).
2. A running workspace takes a slot, a stopped one none: unit tests of the slot rule and of the local claim files with a dead pid; Coder test with the fake coder (`packages/cli/test/helpers/fake-coder.ts`) listing `running`/`stopped` workspaces, a parked ticket freeing its slot and queuing again.
3. The feature rule and the ticket rule: unit table over `canStart` (limit 6: 5 features refused at 5, tickets accepted until 6).
4. Queued ticket not counted as silence or failure: an orchestrator/runner test with a limit that makes a ticket wait, asserting no failure, no crash line, the attempt number unchanged.
5. Queued launch: a CLI test that `run` prints its place and that an aborted launch says it dropped; a viewer test for the queued launch.
6. States: `status.test.ts`, `standing.test.ts` and a viewer rendering test for `queued`; a trace without `queued` still reads.
7. Limit 2, two features of several tickets each both reach the end of their tickets: an integration test on the local runner with several features.

## Demo

`pnpm demo:queue` (`demo/scripts/runs/queue.sh` and `.ts`, no Coder, no token): a feature of three independent tickets under a limit that makes one queue, with the local runner and stub steps; it prints the ticket `queued` in `bernard status`, then run, and fails if more than the limit ever ran at once. Added to `package.json` and listed under _What it shows_ in `demo/README.md`.
