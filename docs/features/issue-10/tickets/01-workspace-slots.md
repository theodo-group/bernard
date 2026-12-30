# 01 - The limit, the slots and the wait in the runner

Graph: `ticket`
Depends on: none

## Goal

Cap the workspaces a person's runs hold at once on a project, with a reserve for tickets (ADR-0084), and make a ticket whose runner finds no slot wait before its step starts.

## Scope

- `packages/contracts/src/config.ts` (+ its test): `maxWorkspaces` on the `coder` and `local` runners, `z.number().int().min(2).default(6)`, with JSDoc.
- `packages/cli/src/runners/slots.ts` (new): the `Slots` port (`acquire(kind, { onQueued, signal })`, `held()`), the pure rule `canStart({ limit, features, total, kind })`, reserve `max(1, floor(limit / 3))`, FIFO inside one process, polling wait.
- `packages/cli/src/adapters/coder/slots.ts` (new) and `list.ts`: count the person's running or starting workspaces of the project's template; slot taken in `createCoderRunner.prepare` before `ensureWorkspace`; a ticket workspace already running takes none; the feature workspace hosting the run counts and is not queued again.
- `packages/cli/src/adapters/local/slots.ts` (new) and the local runner: a claim file per slot under `<scratch>/slots/` tied to the holder process (`processes/lock.ts`), freed in `removeWorktree` and `park`.
- Wait place in the attempt flow (`attempt.ts` / `step-run.ts` as needed): `prepare` is awaited before the step's clock starts.
- `packages/cli/src/config.ts`: `BERNARD_MAX_WORKSPACES` read by a hosted run, below `factory.local.ts` on a machine.
- Tests: `packages/cli/test/helpers/fake-coder.ts` and the tests of the runners.

## Acceptance criteria

- `config.test.ts`: default is 6 on both runners; 1 and 2.5 are rejected; `factory.local.ts` overrides it.
- `canStart` table with limit 6: a feature is refused once 5 feature workspaces hold slots; a ticket is accepted until 6 are held; limit 2 gives reserve 1.
- Coder, with the fake coder: `running` and `starting` workspaces of the template count, `stopped` ones and other templates do not; a parked ticket frees its slot and queues again when answered.
- Local: a claim file of a dead pid frees its slot; a live one counts; `park` and `removeWorktree` release.
- A ticket that waits in the queue records no step failure, no crash line, no silence, and its attempt number is unchanged once it starts.
- Within one process, two waiting tickets start first in, first out.
- Existing behaviour kept: with a limit not reached, runs start without wait and the existing runner tests pass unchanged.

## Leaves out

The launch lock, `bernard run` and `resume` waiting, the `queued` state in status, trace and viewer, docs, demo.
