# Several ticket flows in one pipeline

Accepted · 2026-10-26

## Context

Every ticket went through the one `pipeline.delivery` graph (ADR-0015). Tickets of one feature need different flows: a fullstack feature splits into backend tickets and frontend tickets, which do not run the same steps.

## Criteria

1. **A flow per kind of ticket**: a fullstack feature splits into backend tickets and frontend tickets, which do not run the same steps.
2. **Explicit over implicit**: a ticket goes through the graph the upstream step chose for it, never one it fell into, and the config shows every graph a ticket can take.
3. **Graph names apart from fields**: a graph name must not collide with a field of `delivery`, such as `default`.
4. **Upstream keeps its shape**: upstream is an ordered list of steps with modes, not a graph, and needs its own redesign.

## Options

- **A `default` graph for the tickets that name none.** Explicit over implicit. A ticket of a project with several graphs goes through the one the upstream step chose for it, never one it fell into (2). With a single graph there is nothing to choose, so no field is needed.
- **`pipeline.delivery.graphs`, every ticket naming its graph when there are several.** It names the project's ticket graphs, each with its own `start`, `steps` and `maxFailures` (1). A ticket names its graph in its `graph` field, which the upstream step writes, and with several graphs the orchestrator fails the feature on a ticket that names none (2). The upstream step must know the graph names.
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

Several graphs, every ticket naming its graph when there are several. The project names its ticket graphs, each whole and on its own, and declaring them replaces the core's.

- The upstream step that reports the tickets chooses the graph of each.
- With one graph there is nothing to choose, and a ticket need not name it.
- With several, a ticket that names none, or an unknown one, is refused with the graphs the project declared: it never falls into one.
- Each graph is checked and drawn on its own.

## Consequences

- Choosing a ticket's graph is the job of the upstream step that splits the feature, which must know the graphs.
- Declaring several graphs is the first of three steps toward several flows in one repo, before segments shared between graphs and named pipelines.
