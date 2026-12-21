# How the tickets step learns the graphs

Accepted, amended by ADR-0071 · 2026-11-23

## Context

With several ticket graphs, every ticket names its graph, and the `tickets` step writes it (ADR-0028). Its skill had to know the graph names and the rule that sends a ticket to each. Each project wrote that rule in an overlay skill that overrode the core's `tickets`: Bernard's own overlay and the demo's both did, and each copied the core's sizing and `git grep` rules with it. The graph names and their rules lived in two places, the config and the skill, and drifted: a skill kept describing a `config-evolution` graph in terms the config no longer held.

## Criteria

1. **Explicit**: the session is told the graphs it can route to, not left to know them.
2. **One source of truth**: a graph's name, steps and the rule that routes to it live in the config only.
3. **The request tells the session what it needs**: the `tickets` step finds what it needs in its own request (ADR-0005).
4. **The core's rules stay shared**: a project that has several graphs does not copy the core skill to route.

## Options

- **Rules in the overlay skill, as today.** The overlay names the graphs and says which ticket goes where. The config and the skill say the same thing twice (2), the session knows the graphs only because someone wrote them down (1, 3), and an overridden skill copies the core's rules (4).
- **The core skill reads `.factory/pipelines.ts` itself.** The skill finds the graphs where they are declared (2). The session parses a TypeScript file, which an overlay may build with code, and the orchestrator does not know what it read (1, 3 🔴). The core stays shared (4).
- **A description in the config, sent in the request.** Each graph declares a `description`, required with several graphs. The orchestrator puts the graphs, with their steps, their write scopes and whether a ticket merges itself, in the request of the `tickets` step, and the core skill routes on the descriptions. The config is the only source (2), the request carries what the session needs (1, 3), and no project overrides the skill to route (4).

## Comparison

| Option | 1. Explicit | 2. One source | 3. The request tells | 4. Core rules shared |
| --- | --- | --- | --- | --- |
| Rules in the overlay skill | 🟠 | 🔴 | 🔴 | 🔴 |
| The core skill reads the config file | 🟠 | 🟢 | 🔴 | 🟢 |
| A description in the config, sent in the request | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A description in the config, sent in the request. It is the only option with no 🔴.

- A graph has an optional `description`; with several graphs the config load refuses a graph without one, naming it.
- The request of the `tickets` step carries `graphs`: for each graph in declaration order its name, description, steps in order from `start` with the paths each may write, and `mergesItself`, whether a ticket merges itself.
- The core `tickets` skill routes each ticket to the graph whose description fits it, keeps a ticket's scope within the paths its graph's steps may write, and holds the `git grep` and tracker key rules the overlays held.
- Tickets the delivery cannot schedule fail the step with the failure class `invalid-tickets`, and its retry receives the reason as feedback: for a missing or undeclared `graph` with several graphs, the declared graphs. They no longer crash the run.
- Bernard's overlay and the demo's drop their `tickets` skill: the rules that were not routing go in the descriptions.

This amends ADR-0028: the upstream step's skill no longer has to know the graph names.

Amended by ADR-0071: the `tickets` step is a step of the upstream graph, which every upstream graph declares and which alone reaches `DELIVER`. Its request, its skill and its `invalid-tickets` failure are as above.

## Consequences

- A project writes the rule that routes a ticket in a graph's `description`, in the config, as a sentence the session reads.
- A skill that overrides `tickets` still works, and reads `graphs` in its request too.
- `mergesItself` stands in until a graph declares its ending.
- A crash reruns the session with no feedback, so it would repeat the same tickets until its budget is spent: every check on the tickets (no ticket, duplicate ids, unknown dependencies, cycles, graphs) is a failure with its reason.
