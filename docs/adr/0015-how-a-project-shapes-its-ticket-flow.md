# How a project shapes its ticket flow

Accepted · 2026-10-13

## Context

A ticket's delivery was hard-coded in the orchestrator: implement, validate, review, PR, then a human review that ignored gate policies and passed on the merge. A project could not remove a gate as it gained confidence, nor add a step.

## Criteria

1. **Projects shape their flow**: a project could not remove a gate nor add a step, and in code every new shape of flow needs a core change.
2. **The merge is the team's**: merging is the human's act at the review, and whether a ticket is merged is a fact of the forge, which the orchestrator observes, whoever merged.
3. **Only the orchestrator routes**: a skill the model could invoke would let one step chain into another without the orchestrator (ADR-0005), with no budget, cause or write scope.
4. **Readable config**: a patch is hard to read against a default that moves, and a `RETRY` in `onFail` would say what a missing target already means.
5. **Code needs a consumer**: the core ships only what it consumes (ADR-0013).

## Options

- **Keep the flow in code, with switches per gate.** Every new shape of flow needs a core change, and the switches multiply (1).
- **A graph of steps in `pipeline.delivery`, written whole by the project.** The ticket flow becomes data, which the orchestrator compiles into the ticket machine: removing a gate means deleting it and reconnecting its edges, and a project adds its own steps (1). The default graph stops at the human review, and a merge is a human act the orchestrator observes (2). Only the orchestrator starts a step, so every skill a step runs sets `disable-model-invocation: true` (3). A project that sets `delivery.steps` writes the whole graph, and `bernard sync` warns when the core's default graph changed under it (4). Merging, resolving conflicts and applying a reviewer's comments are project-specific, so a project that wants the factory to do them adds its own steps (5).
- **A `RETRY` keyword in `onFail`.** Running again is what a missing target already means, and `retry` stays the human event (4).
- **Overlay patches on the default graph.** A patch is hard to read against a default that moves (4). The project writes its whole graph, and sync flags a changed default.
- **A core `merge` step, with `resolve-conflict` and `apply-pr-feedback`.** Merging is the human's act at the review, and acting on a reviewer's comments needs that reviewer, to sort the fixes from the replies and to ask when a comment is ambiguous (2). Neither has a consumer in the core (5, ADR-0013).
- **Steps that report a merge.** Whether a ticket is merged is a fact of the forge, which the orchestrator observes, whoever merged (2).
- **Gates that merge.** A merge can fail, and a failure needs routes and a budget, which only a step has. A gate only observes the merge (2).
- **Step skills the model can invoke.** The orchestrator does not need it, and the model would route the ticket in its place (3). Every session would also carry the descriptions of the steps it is not running.

## Comparison

| Option | 1. Projects shape | 2. Merge is the team's | 3. Orchestrator routes | 4. Readable config | 5. Consumer |
| --- | --- | --- | --- | --- | --- |
| Flow in code, with switches | 🔴 | ⚪ | ⚪ | ⚪ | ⚪ |
| A graph of steps, written whole | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| `RETRY` in `onFail` | 🟢 | ⚪ | ⚪ | 🔴 | ⚪ |
| Overlay patches | 🟢 | ⚪ | ⚪ | 🔴 | ⚪ |
| A core `merge` step | ⚪ | 🔴 | ⚪ | ⚪ | 🔴 |
| Steps that report a merge | ⚪ | 🔴 | ⚪ | ⚪ | ⚪ |
| Gates that merge | ⚪ | 🔴 | ⚪ | ⚪ | ⚪ |
| Model-invocable step skills | ⚪ | ⚪ | 🔴 | ⚪ | ⚪ |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A graph of steps, written whole by the project. The ticket flow is data, which the orchestrator compiles into the ticket machine. The core ships a default graph; a project that wants another writes all of it, and merges nothing with a default that moves.

- **A step says where its results go**: where it passes, where a failure goes, by its class if need be, and where it leaves once its failures are spent. A step that says nothing of a failure runs again.
- **The budget is the step's**, and counts each of its failures wherever they were sent. A step out of budget leaves by a route of its own, or waits for a human.
- **A gate runs nothing: it waits on a human**, unless its policy is to approve and log it. It passes when the team approves or merges. Changes requested go to a step only when the graph names one: otherwise the team acts on its own review.
- **A step knows why it was started**: it receives the failures that sent the ticket to it, and not those of every earlier attempt. One reached because another step ran out of tries is told so, and does its own job rather than fix that failure.
- **A merge at a gate is a human act the orchestrator observes**, never a step's report. Applying a reviewer's comments is project-specific: a project that wants the factory to do it adds its own step.
- **A crash is not a failure**: it runs the same step again, on a budget apart.
- **Only the orchestrator starts an autonomous step.** A step the model could invoke would let one chain into another without the orchestrator (ADR-0005): an `implement` that sees a red CI would open the pull request itself, with no budget, cause or write scope.
- **A graph that cannot run is refused when the config loads**, not when a ticket reaches the fault.

## Consequences

- Removing a gate means deleting it and reconnecting its edges.
- Two steps that run the same work are two steps, each with its own budget and write scope.
- A feature in flight finishes on the graph it started with: a config change applies to the next feature.
- A ticket that is done lets its dependents start, so the graph's end decides what they build on.
