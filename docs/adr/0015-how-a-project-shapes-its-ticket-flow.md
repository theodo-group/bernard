# How a project shapes its ticket flow

Accepted, amended by ADR-0022, ADR-0028, ADR-0036, ADR-0041, ADR-0043, ADR-0045, ADR-0055, ADR-0056 and ADR-0067 · 2026-10-13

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

A graph of steps in `pipeline.delivery`, written whole by the project. The ticket flow is now data: `pipeline.delivery` holds a graph of steps, which the orchestrator compiles into the ticket machine. The core ships a default graph; a project that sets `delivery.steps` writes the whole graph. Amended by ADR-0028: `delivery.graphs` declares several graphs, each with its own `start`, `steps` and `maxFailures`, and a ticket names the one it goes through.

The default graph stops at the human review: `implement`, `validate`, `code-review` and `apply-review`, then `pull-request`, which opens the pull request and drives its CI green so that it is green before the team reviews, then the `human-review` gate, then `DONE`. What follows the review is the team's: it acts on its own review, then approves or merges the pull request. Merging the pull request, resolving conflicts with the base and applying a reviewer's comments are project-specific, so a project that wants the factory to do them adds its own steps. Amended by ADR-0036 and ADR-0056: the core resolves the conflicts with the target, in `prepare` and `describe`, and the default graph ends `… → ready-for-review → DONE`, with no `human-review` gate. `DONE` follows one of three endings, a call to `merge` or `ready-for-review` or a step that runs `report`, and a gate cannot precede it. Upstream steps keep their `auto`, `generate` and `interactive` modes.

- A **step** runs one skill in a harness session: the skill with its name, or the one its `skill` field names. A **gate** (`gate: true`) runs no skill and waits on a human. Amended by ADR-0043: a third kind, the **segment call**, runs a shared sub-graph.
- `onPass` names the next step, or `DONE`, which ends the ticket.
- `onFail` names the step a `failed` result goes to, or one per failure class with an optional `default`. When it says nothing, the step runs again.
- `maxFailures` counts every `failed` result of a step, whatever its target. Once it is spent, the step leaves through `onExhausted`: a step, `DONE`, or `BLOCK` (the default). `BLOCK` waits for a human `retry`, which resumes where the last failure was sent. The budget refills when the step passes, on that `retry`, and when the step leaves through `onExhausted` to a step or `DONE`. Amended by ADR-0067: `retry --from <step>` leaves `BLOCK` for a run step the human names, and refills the budget of that step too.
- A gate leaves through `onPass` when the team approves the pull request (`gate.approved`) or merges it (`pr.merged`). With `onChanges`, a change request (`gate.changesRequested`) sends the ticket to that step with the reviewer's feedback; only that step receives it, every time it runs, until it passes or the gate decides again. Without `onChanges`, the team acts on the review itself and the gate waits. A gate has a policy, `block` or `decide-and-log`, which approves without merging.
- The step a failure is sent to receives it in `failures`, the list of the failed attempts that sent it there, one for a plain step: each with the step and its attempt, the failure class and error, and the `handoffDir` of that attempt's handoff. On an `onExhausted` edge to a step, the failure is marked `exhausted`: the step it names ran out of tries, and the next step does its own job instead of fixing it. That step keeps the exhausted failure in `failures` on each of its attempts, its retries and a human `retry` included, before its own last failure, until the ticket leaves it: a retry knows the pipeline moved on, and does not take its own refusal for a fault to fix.
- A merge is a human act the orchestrator observes, never a step's report: the gate records it when `pr.merged` arrives. Today a human sends that event with `bernard resume --merged`; a forge adapter watching the pull requests will. Amended by ADR-0056: a graph that ends on `merge` lands its tickets, which the orchestrator knows at load; a project step that merges by itself otherwise leaves its ticket unmerged in the orchestrator's eyes.
- Crashed runs are not failures: they re-run the same step on a separate budget, `pipeline.maxCrashes`, shared with upstream steps.

`DONE` and `BLOCK` are uppercase, so they never collide with a step name. The config load rejects a target that is neither a step nor an allowed keyword, a `start` that is missing or a gate, a cycle made only of `onPass` edges, and a step unreachable from `start`. `bernard sync` fails on a step whose skill neither the core nor the overlay has, or whose skill the model can invoke, and warns when the core's default graph changed under a project that wrote its own.

Only the orchestrator starts a step, so every skill a step runs sets `disable-model-invocation: true`. The orchestrator passes `/<skill>` as the session's prompt, which the flag does not block. A skill the model could invoke would let one step chain into another without the orchestrator (ADR-0005): `implement` seeing a red CI and running `pull-request` itself, with no budget, cause or write scope.

This amends ADR-0007, whose ticket gate now has a policy and ends the factory's work on the ticket: the factory no longer applies the humans' review of the final PR, nor merges it. It also amends ADR-0012, whose failure routes now live on each step and whose round budgets become per-step failure budgets.

## Consequences

- Removing a gate means deleting it and reconnecting its edges.
- The core ships `implement`, `validate`, `code-review`, `apply-review`, and the skills of its two ending segments (ADR-0036, ADR-0056): `prepare`, `ci-fix` and `report`. The pull request is opened on the project's forge, through the forge port, by `bernard ready-for-review`; a project with its own way to open one overrides the segment (ADR-0010).
- Write scopes are keyed by the step's id, so two steps that run one skill have their own scope. Amended by ADR-0052: they were keyed by skill.
- A ticket reaching `DONE` lets its dependents start, once the team has finished with it, so none stacks on a branch still under review. The dependents of a merged ticket branch off main; those of a ticket approved without a merge stack on its branch (`stackOn` in their requests, which the runner adapter maps to that ticket's branch); a ticket with more than one unmerged dependency is blocked with an error. Amended by ADR-0022: the orchestrator names the branches, and a ticket's requests carry its `branch` and `baseBranch` instead of `stackOn`.
- A feature in flight finishes on the graph it started with: `restore` rebuilds the machine from the pipeline saved in its state, so a config change applies to the next feature.
- A step no longer receives the failure classes of all its previous attempts, only the cause that sent it there.
