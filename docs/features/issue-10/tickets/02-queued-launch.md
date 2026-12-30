# 02 - Queued launch: `bernard run`, `bernard resume` and the hosted limit

Graph: `ticket`
Depends on: 01-workspace-slots

## Goal

A feature launch that finds no slot waits in the terminal and shows its place; launches from one checkout take turns; a Coder-hosted run receives the limit.

## Scope

- `packages/cli/src/commands/feature.ts` and the launch path of `run` and `resume`.
- Launch lock `<scratch>/locks/launch.lock` through the lock module (`packages/cli/src/lock.ts` / `processes/lock.ts`), held while the feature's slot is acquired.
- The launch forwards the limit as `BERNARD_MAX_WORKSPACES` in the run session's environment, like `BERNARD_STARTED_BY`.
- The `Slots` hook for a launch (`onQueued` place) reused from ticket 01; a launch handle the viewer can also use.

## Acceptance criteria

- CLI test: `bernard run` with no free feature slot prints `queued: place N of M`, then starts when a slot frees.
- Same for `bernard resume`.
- Abort (Ctrl-C / SIGHUP) while queued prints `launch dropped: not started` and starts nothing.
- Two concurrent launches from one checkout acquire in turn: with limit 2 they never both take the feature slot.
- A Coder launch passes `BERNARD_MAX_WORKSPACES` with the limit of the launching machine's config.
- Existing behaviour kept: a launch with a free slot starts at once and prints no queue line.

## Leaves out

The viewer's own queued launch (ticket 04), `queued` in status and trace, docs.
