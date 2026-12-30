# Failures and human events

What a step can end on, how a crash counts, and what each event of a human does to a feature or a ticket.

- **A human does it with**: [Operate a run](../recipes/operate.md).
- **A project routes a failure in**: [Steps](../overlay/steps.md#run-an-agent-step) and the [recipe](../recipes/graphs.md#route-a-failure-by-its-class).
- **Budgets, routes and what a step is told of a failure**: [Pipeline graph](pipeline-graph.md#failures).

## What a step ends on

| End | When | What follows |
| --- | --- | --- |
| `passed` | The session or the command says so | `onPass`, once its [decisions](decisions.md) are settled |
| `failed` | Another try can fix it | `onFail`, by its failure class, or by the lane that failed for a parallel step |
| `blocked` | Another try is useless until something outside the step changes | The step waits for a human, whatever its class |
| a crash | No result: a silent or stopped session, an answer that is missing or invalid, an error of the work around it | The step runs again, while it has crashes left |

- A class is an open string: one the `onFail` map does not hold takes the default route, and nothing validates it (ADR-0012).
- The orchestrator names two classes itself, `out-of-scope-write` and `invalid-tickets`. A command that fails and names none takes the default route.
- `bernard merge` and `ready-for-review` name `conflict`, `uncommitted` and `ci-red`. The CLI fails a `tickets` step with `unknown-tracker-key` when the tracker has no such key.
- A step's request holds `failureClasses`: the keys of its `onFail` but `default` and `out-of-scope-write`. It is left out when there is none (ADR-0044).
- A command that exits `0` with a class in its result has passed: the class is ignored, with a warning.

## Attempts

- Each run of a step takes the next number of that step in the history, and a record folder of its own, `<step>-<n>/`. A crash is one of them (ADR-0058).
- The rerun of a crash receives the `failures` the crashed attempt had. The error of the crash is not among them.
- A block or a fresh start of a step that ran uses its number up, with the result `blocked`. A block of a step that waited, or whose write scope was being checked, uses none.

## The events

`HumanEvent` holds them all. A feature or one ticket takes an event, and only a ticket takes `allow` and `fresh`.

| Event | Taken by | Sent with |
| --- | --- | --- |
| `gate.approved`, `pr.merged`, `gate.changesRequested` | a [gate](pipeline-graph.md#gates) | `bernard resume`, the viewer |
| `step.completed` | an interactive step, upstream only | `--upstream-done` |
| `decisions.confirmed`, `decisions.answered` | a step that waits on its [decisions](decisions.md) | `bernard resume`, the viewer |
| `retry`, with an optional `from` | a step left `failed` or `blocked`, `BLOCK`, a feature that is held | `bernard resume`, the viewer |
| `allow` | a ticket's step left `failed` or `blocked`, `BLOCK` | `bernard resume`, the viewer |
| `block` | any step, and the delivery of a feature | `bernard block` |
| `fresh` | a ticket that started and is not `DONE` | `bernard run -t <ticket> --fresh` |

- Nothing else is asked of a human, and no event comes from a forge or a tracker (ADR-0007).
- The CLI checks an event against the records before it sends it, but `step.completed`. A refusal names what the target waits on, and the command that answers it.
- While a process drives the feature, only the answers of a gate and a `retry` go through, by the [inbox](records-and-resume.md#the-inbox).

## Block

- Every step state but those of a lane takes `block` and goes to the machine's `BLOCK` with its reason. A lane's parallel step takes it for all of its lanes (ADR-0049).
- `BLOCK` and `tracking` take none: a ticket already out of failures, or a feature whose tracking failed, is refused. So is a second block of a feature that is held.
- A block of a step whose write scope was not checked yet keeps the outcome of its session: a `retry` only checks again.
- A feature in delivery is held: no ticket starts, and each ticket that started and is not done gets a `block` of its own, marked `byFeature`. One already in `BLOCK` keeps its reason.
- The feature's `block` holds the tickets it parked. Its `retry` ends the hold and sends a `retry` to those a human did not revive or block since.
- A `retry` of one ticket leaves the feature held, and that ticket runs. The downstream starts once every ticket is done and the feature is not held.

## Retry from another step

- The targets are the steps of the ticket's graph at its top level that run something: agent steps, commands, parallel steps and the steps of a segment call. A gate and a lane are none (ADR-0067).
- A feature's own steps take no `from`.
- A parallel step runs all of its lanes again.
- The step receives the latest failure whose `onFail` leads to it, the implicit route of a step to itself included, and none when there is none. It is never marked `exhausted`.
- Its `error` comes along only when the step that failed has not run since.
- It is refused while another step holds a session whose write scope was not checked.

## What a run waits on

- A run is stalled when its feature is not done and nothing runs, lands, parks or is being sent. It says what it waits on, one line per human wait with its command, and exits `1`.
- `bernard status` reads the same waits from the records.

## Where it lives

- `packages/contracts/src/handoffs/handoff.ts`: the results.
- `packages/orchestrator/src/status/answer.ts`: `HumanEvent`.
- `packages/orchestrator/src/step/node.ts`: the states of a step, and the events each takes.
- `packages/orchestrator/src/step/history.ts`: the attempts, and the failure a retry forwards.
- `packages/orchestrator/src/feature/feature-command.ts` and `block-implementations.ts`: an event of the feature, and a block.
- `packages/orchestrator/src/graph/retry-steps.ts`: the targets of a retry.
- `packages/cli/src/answers/`: the flags, the refusals, `bernard block` and the waits.
- `packages/cli/src/session/pulse.ts`: when a run is stalled.

## Decisions

- [ADR-0007](../adr/0007-how-humans-take-part-in-the-pipeline.md): gates are states of the orchestrator, and an autonomous session asks nothing.
- [ADR-0012](../adr/0012-how-a-steps-failures-are-told-apart-and-routed.md): the project defines the failure classes and routes them.
- [ADR-0044](../adr/0044-which-failure-classes-a-step-is-told.md): a step is told the classes its `onFail` routes.
- [ADR-0049](../adr/0049-how-a-human-blocks-a-ticket.md): one parking state per machine, and a command that takes the lock.
- [ADR-0058](../adr/0058-a-crash-is-an-attempt-of-its-own.md): a crash is an attempt.
- [ADR-0067](../adr/0067-how-a-parked-ticket-is-retried-from-another-step.md): `retry` carries the step to run.
