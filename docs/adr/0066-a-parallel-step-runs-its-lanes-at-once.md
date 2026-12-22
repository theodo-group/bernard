# A parallel step runs its lanes at once

Accepted · 2026-11-26

## Context

A ticket graph runs one step at a time, and `validate` then `code-review` take the time of both although neither reads the other's result. The team asks for steps that run together. The graph loops (`validate` back to `implement`, `code-review` to `apply-review`), so a list of dependencies between steps would not do: what runs together must have a join that says where a failure goes, and the budget, the record and the write scopes of ADR-0014 and ADR-0062 must still mean something when two sessions work in one working copy.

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

- **The lanes** are steps the graph declares. A lane takes no route of its own, belongs to one parallel step, and nothing else routes to it: it leaves only by the join.
- **The failure rule.** The parallel step passes once every lane passed. When a lane fails, the others run to their end, then the first failed lane, in the order the step lists them, picks the route. The step it routes to receives the failure of every failed lane.
- **The budget counts the join**, once, not each lane. A crash retries the lane alone. A route back to the parallel step runs every lane again; a retry after a block runs again only the lanes that did not end.
- **Disjoint scopes.** The lanes' write scopes may not overlap. The load compares the globs conservatively, and refuses a pair it cannot tell apart. A lane with no scope is read-only. One checkpoint serves every lane, and a lane's scope check never restores a sibling's write (ADR-0062).
- **The cost.** The lanes share one working copy. A lane that writes into a sibling's scope goes unseen, and a read-only lane sees the changes of a writing sibling. We document both and prevent neither.
- **The record.** A lane's attempts are attempts of the ticket like any other, under the lane's own step.

## Consequences

- A project that wants two steps at once declares both, and gives each writing lane a scope of its own.
- The machine holds a state per step, not one for the running step.
- The viewer and `bernard pipeline` draw the lanes side by side, in one parallel step.
