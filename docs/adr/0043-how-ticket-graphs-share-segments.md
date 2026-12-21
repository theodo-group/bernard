# How ticket graphs share segments

Accepted, amended by ADR-0036, ADR-0045 and ADR-0055 · 2026-11-04

## Context

Ticket graphs repeat the same chains of steps, such as the review loop (`code-review` and `apply-review`) or the pull request and its human review. Each graph (ADR-0028) writes its own copy, and the copies drift. ADR-0028 announced segments shared between graphs as the next step toward several flows in one repo.

## Criteria

1. **Write a chain once**: two graphs that call a segment run the same steps, and one edit changes both.
2. **The orchestrator stays simple**: it keeps running run steps and gates, with their state, failure budgets and records (ADR-0015).
3. **Explicit over implicit**: the config shows how a segment is entered and where each of its ways out goes.
4. **The saved config is what the project wrote**: the record of a run and the viewer show the segments as written.

## Options

- **Copy-paste, or YAML anchors.** Nothing to build, but the copies drift (1), and the config is TypeScript.
- **Segments that leave through a free target.** A segment's edges name steps of the calling graph. It knows the graph that calls it, so two graphs cannot share it (1, 3).
- **Segments that call segments.** One more level of reuse, at the cost of a call cycle to detect and a deeper expansion (2). A longer segment does the same.
- **Segments with named exits, expanded when the machine is compiled.** `delivery.segments` is a global pool. A segment has a `start`, `steps` and `exits`; a graph step `{ segment, exits }` calls it and wires each exit to a step of its graph, `DONE` or `BLOCK`. A pure function expands each graph into run steps and gates, which the orchestrator compiles as before (1, 2, 3, 4).
- **Segments expanded when the config is parsed.** The saved pipeline would hold the expanded graph, not what the project wrote (4).

## Comparison

| Option | 1. Write once | 2. Orchestrator simple | 3. Explicit | 4. Saved as written |
| --- | --- | --- | --- | --- |
| Copy-paste, YAML anchors | 🔴 | 🟢 | 🟢 | 🟢 |
| Free-target exits | 🟠 | 🟢 | 🔴 | 🟢 |
| Nested segments | 🟢 | 🟠 | 🟢 | 🟢 |
| Named exits, expanded at compile time | 🟢 | 🟢 | 🟢 | 🟢 |
| Expanded at parse | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Segments with named exits, expanded when the machine is compiled. This amends ADR-0015: a step is a run step, a gate, or a third kind, the **segment call**.

- A segment lives in `pipeline.delivery.segments`. It has a `start` (a step, never a gate), at least one distinct `exits`, and `steps`, run steps and gates as in a graph. An edge of the segment targets a step of the segment or one of its exits, never `DONE`; `BLOCK` stays an `onExhausted` target.
- A call is `{ segment, exits }`: `exits` maps every exit of the segment to a step of the calling graph, `DONE` or `BLOCK`. An edge to the call enters the segment at its `start`; a graph may start at a call.
- `expandGraph` replaces each call by its own copy of the segment's steps, named `call--step`, with each step keeping the skill it ran under its own name. Two calls have separate states and failure budgets. The orchestrator, `bernard sync`, `bernard pipeline` and the viewer take the expanded graphs from `deliveryGraphs`; the saved pipeline keeps the segments.
- The config load rejects an unknown segment, an unwired exit or an exit the segment does not have, a call exit wired to an unknown step, `BLOCK` wired to an exit that an edge other than `onExhausted` reaches, a segment that is wrong on its own, and any problem of the expanded graph (an `onPass` loop through a segment, a call no edge reaches).
- No segment calls a segment: expansion is one pass and no call cycle exists. A longer segment does the same.
- Segments are for ticket graphs. `upstream` does not change.
- Amended by ADR-0036 and ADR-0056: the core ships two default segments, `merge` and `ready-for-review`, which the default graph and the default downstream call. A project overrides one by declaring a segment of the same name, and never renames it: it spreads the exported `MERGE_SEGMENT` or `READY_FOR_REVIEW_SEGMENT` to change one step.

## Consequences

- A step of a graph with a call is named `call--step` in records, the viewer and `bernard pipeline`. `KebabCase` forbids `--`, so no step written by hand can clash.
- A consumer that reads `delivery.graphs[...].steps` must go through `deliveryGraphs`: the raw steps include calls.
- A segment's steps use the calling graph's `maxFailures` unless they set their own.
