# Several ticket flows in one pipeline

Accepted, amended by ADR-0065 and ADR-0071 · 2026-10-26

## Context

Every ticket went through the one `pipeline.delivery` graph (ADR-0015). Tickets of one feature need different flows: a fullstack feature splits into backend tickets and frontend tickets, which do not run the same steps.

## Criteria

1. **A flow per kind of ticket**: a fullstack feature splits into backend tickets and frontend tickets, which do not run the same steps.
2. **Explicit over implicit**: a ticket goes through the graph the upstream step chose for it, never one it fell into, and the config shows every graph a ticket can take.
3. **Graph names apart from fields**: a graph name must not collide with a field of `delivery`, such as `default`.
4. **Upstream keeps its shape**: upstream is an ordered list of steps with modes, not a graph, and needs its own redesign (amended by ADR-0071: upstream became a graph).

## Options

- **A `default` graph for the tickets that name none.** Explicit over implicit. A ticket of a project with several graphs goes through the one the upstream step chose for it, never one it fell into (2). With a single graph there is nothing to choose, so no field is needed.
- **`pipeline.delivery.graphs`, every ticket naming its graph when there are several.** It names the project's ticket graphs, each with its own `start`, `steps` and `maxFailures` (1). A ticket names its graph in its `graph` field, which the upstream step writes, and with several graphs the orchestrator fails the feature on a ticket that names none (2). The upstream step's skill must know the graph names (amended by ADR-0065: it reads them from its request).
- **The graphs at the root of `delivery`, next to `default`.** A graph could not be named `default`, and graph names would share a namespace with fields (3).
- **The upstream steps as a `feature` graph in `graphs`.** At the time, upstream is an ordered list of steps with modes, not a graph, and needs its own redesign (4).
- **The core's graph always available, next to the project's.** Setting `graphs` replaces it, as setting `steps` replaced the default graph, so the config shows every graph a ticket can take (2).

## Comparison

| Option | 1. A flow per kind | 2. Explicit | 3. Names apart from fields | 4. Upstream's shape |
| --- | --- | --- | --- | --- |
| A `default` graph | 🟢 | 🔴 | ⚪ | ⚪ |
| `delivery.graphs`, named per ticket | 🟢 | 🟢 | 🟢 | 🟢 |
| The graphs at the root of `delivery` | 🟢 | ⚪ | 🔴 | ⚪ |
| Upstream as a `feature` graph | 🟢 | ⚪ | ⚪ | 🔴 |
| The core's graph always available | 🟢 | 🔴 | ⚪ | ⚪ |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

`pipeline.delivery.graphs`, every ticket naming its graph when there are several. `pipeline.delivery.graphs` now names the project's ticket graphs, each with its own `start`, `steps` and `maxFailures`. Without `delivery`, the pipeline has one graph, `ticket`, the core's default.

- A ticket names the graph it goes through in its `graph` field, which the upstream step that reports the tickets writes.
- With one graph, a ticket that names none goes through it: the core's `tickets` skill keeps reporting tickets without a `graph`.
- With several graphs, every ticket names one. At handoff, the orchestrator fails the feature on a ticket that names none or names an unknown graph, and the error lists the declared graphs.
- The orchestrator compiles one ticket machine per graph, and spawns each ticket on its graph's machine.
- The config load checks every graph as ADR-0015 checks the one; `bernard sync` checks the skills of every graph's steps.
- `bernard pipeline` draws every graph.

This amends ADR-0015: `delivery.start`, `delivery.steps` and `delivery.maxFailures` move into each graph of `delivery.graphs`. It is the first of three steps toward several flows in one repo, before segments shared between graphs and several named pipelines.

The upstream steps as a `feature` graph are deferred to the named pipelines. ADR-0071 makes `upstream` a graph, of its own beside `delivery`, not one of its `graphs`.

## Consequences

- Choosing a ticket's graph is the job of the upstream step that splits the feature: its skill must know the graph names (ADR-0065: its request carries them).
- The ticket machines are registered under one actor key per graph. XState types actors by literal key, so they are all typed as one.
- `machines.json`, which `bernard run` writes, holds one ticket machine per graph, under `tickets`.
