# A parallel step runs its lanes at once

Accepted · 2026-11-26

## Context

A ticket graph runs one step at a time, and `validate` then `code-review` take the time of both although neither reads the other's result. The team asks for steps that run together. The graph loops (`validate` back to `implement`, `code-review` to `apply-review`), so a list of dependencies between steps would not do: what runs together must have a join that says where a failure goes, and the budget, the record and the write scopes of ADR-0014 and ADR-0062 must still mean something when two sessions work in one working copy.

ADR-0056 says `DONE` follows one ending, a `merge` or `ready-for-review` call or a `report` step. An ending may now be one of the things that run at once, such as a `report` that runs beside the last checks.

## Criteria

1. **The join is a step of the graph**: where a failure goes, its budget and its exhausted route are drawn and checked at load, as a step's.
2. **A failure is complete**: a lane that fails does not cut the others short, and the step that fixes sees every failure.
3. **The record and the human events keep working**: attempts, `block`, `retry`, `allow` and a replay of the record read one machine.
4. **Safe in one working copy**: two sessions never undo each other's writes, and the cost of sharing is stated.
5. **Simple config**: a graph that runs two steps at once writes one step more, not a new language.

## Options

- **A parallel step that lists lanes.** A fifth kind of step, `parallel: [...]`, whose lanes are steps declared in `steps`. It passes once every lane passed and routes `onFail` once all ran to their end, by the first failed lane in the list. One new step (1, 5), every failure kept (2). The ticket's machine compiles it to a parallel state with a region per lane, and the state of a running step moves to a slot per step (3). The lanes share the working copy: their write scopes may not overlap, which the load checks on the globs (4).
- **`needs:` lists on steps.** Each step names the steps it waits for, and the orchestrator runs what is ready. It has no join to route a failure, so the loops of the graph cannot be written without a second notion (1 🔴), and the checks of a failure's route become run-time questions (2, 5 🟠).
- **A child actor per lane.** Each lane is its own machine. The ticket's events (`block`, `retry`, `allow`, the answers) and the replay's `snapshot.can` checks would not reach it, and `status` would read several snapshots (3 🔴).
- **A global queue of steps.** Any step may be queued beside another, with no declared lane. Nothing says which steps run together, so the scopes cannot be checked at load (4 🔴) and the graph shows no join (1 🔴).

## Comparison

| Option | 1. Join in the graph | 2. Complete failure | 3. Record and events | 4. One working copy | 5. Simple config |
| --- | --- | --- | --- | --- | --- |
| A parallel step with lanes | 🟢 | 🟢 | 🟢 | 🟠 | 🟢 |
| `needs:` lists | 🔴 | 🟠 | 🟢 | 🟠 | 🟠 |
| A child actor per lane | 🟢 | 🟢 | 🔴 | 🟠 | 🟢 |
| A global queue | 🔴 | 🟠 | 🟢 | 🔴 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A parallel step. It is the only option with no 🔴, and its cost, a working copy the lanes share, is the one we state.

- **The lanes.** Steps declared in `steps`: a skill's step, a command step, a gate or a segment call. A lane takes no route of its own, belongs to one parallel step, and nothing else routes to it, nor `start`. A segment call's exits all lead back to the parallel step. A segment holds no parallel step.
- **The failure rule.** The parallel step passes once every lane passed. When a lane fails, the others run to their end, then the first failed lane, in the order of `parallel`, picks the route in the step's `onFail`, a step or a map keyed by lane (a lane with no key takes the default route: the parallel step again). The step it routes to receives the failure of every failed lane. The budget, `maxFailures` and `onExhausted`, counts the parallel step, once per join. A crash retries the lane alone. A route back to the parallel step runs every lane again; a `retry` after a block runs again only the lanes that did not end.
- **The ending lane.** The load checks no rule on a lane that ends the graph yet: that rule belongs to ADR-0056's ending (a `merge` or `ready-for-review` call, or a `report` step), and lands with it. The load now checks it: a lane that ends the graph follows the ending rule like a step.
- **Disjoint scopes.** The lanes' write scopes may not overlap: the load compares the globs by their literal prefixes, conservatively (`src/**` and `src/a/**` overlap, `src/a/**` and `src/b/**` do not), and refuses a pair that does. A lane with no scope is read-only: a write outside its siblings' scopes is restored. One checkpoint, taken on the working copy's queue (ADR-0062), serves every lane, and a lane's scope check never restores a sibling's write.
- **The cost.** The lanes share one working copy. A lane that writes into a sibling's scope goes unseen, and a read-only lane sees the changes of a writing sibling. We document both and prevent neither.
- **The record.** A lane's attempts are lines of the ticket's record, with the lane's own step and attempt number, in the order they ended. The trace tells a lane's attempt from `bernard.step.lane_of`, and its spans overlap.
- **Upstream.** The upstream graph takes no parallel step here. ADR-0071 makes `upstream` a graph of the delivery's step kinds, so it takes one too.

## Consequences

- Leaves to ADR-0056's ending the rule on a lane that ends the graph.
- Cites ADR-0062 (one checkpoint, and the restores, go through the working copy's queue).
- The orchestrator's step state is a slot per step, and the shared actions read the step from their params.
- A project that wants two steps at once declares the lanes in `steps`, and gives each writing lane a scope of its own.
- The viewer draws a parallel step as one box with its lanes side by side, and `bernard pipeline` as a state with a region per lane.
- The demo's `api` graph runs `validate` and `code-review` as a parallel step, and `pnpm demo:replay` checks that their spans overlap.
