# How ticket graphs share segments

Accepted · 2026-11-04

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

Segments with named exits, expanded when the machine is compiled. A **segment call** is a kind of step: it names the segment and says where each exit goes.

- **A segment does not know its caller.** Its edges go to its own steps or to its exits, never to a step of the calling graph nor to its end.
- **A call wires every exit**, so the graph shows each way out.
- **Each call is a copy**: two calls have separate states, failure budgets and records.
- **No segment calls a segment.** Expansion is one pass and no call cycle exists. A longer segment does the same.
- **The saved pipeline keeps the segments as written.** What runs, checks or draws a graph takes it expanded.
- **The expanded graph is checked too**: a problem that only shows once a segment is in its graph is refused when the config loads.

## Consequences

- A step that comes from a call is named after both, in the records, the viewer and the drawings, in a form no step written by hand can take.
- A consumer that reads a graph as declared sees calls, not steps: it must expand it first.
- A segment's step that sets no failure budget takes the calling graph's, so two calls may differ in theirs.
