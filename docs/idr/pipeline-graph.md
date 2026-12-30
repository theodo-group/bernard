# Pipeline graph

How a pipeline's graphs are checked, expanded, compiled and routed, how a ticket gets its graph, and what a run keeps of its pipeline.

- **A project configures it in**: [Pipeline](../overlay/pipeline.md), [Steps](../overlay/steps.md) and [Segments](../overlay/segments.md), which hold the fields, their defaults and what the config load refuses.
- **Its words**: [Pipeline](../glossary/pipeline.md).

How a command step and a parallel step run, and how a graph ends, are in [Steps and endings](steps-and-endings.md).

## Who runs what

- Only the orchestrator starts an autonomous step. Each agent step is a top-level session of the harness, through its driver; a command step starts none (ADR-0005).
- An interactive step is rendered as a skill the model cannot invoke: only a human starts it (ADR-0015).

## Checks at load

- Upstream, each delivery graph, the downstream and each segment share the checks of their edges, `start`, loops and reachability (ADR-0015, ADR-0071).
- A graph is checked as declared, then expanded: a problem of either is reported on the step the project wrote.
- `start` is a step of the graph, never a gate.
- `DONE`, `BLOCK` and `DELIVER` are uppercase, and a declared name never is: the two cannot collide.
- A loop is refused when `onPass` edges alone close it. One that goes through `onFail`, `onChanges` or `onExhausted` is allowed.
- Reachability counts every edge, and the lanes of a parallel step.
- `BLOCK` is a target of `onExhausted` only. A call's exit may lead there when only `onExhausted` edges reach that exit.
- The steps of upstream share no id with those of the downstream nor of a delivery graph, once expanded. Two delivery graphs may share ids, and so may a delivery graph and the downstream (ADR-0071).

## Segment calls

- The parsed pipeline, the record and the trace hold the graphs with their calls, and the whole pool of segments, called or not (ADR-0043, ADR-0045).
- `expandSteps` replaces each call by its copy of the segment. What runs or draws a graph reads it expanded, through `upstreamGraph`, `deliveryGraphs` or `downstreamGraph`: its raw `steps` hold calls (ADR-0043).
- A copied step is named `<call>--<step>`. A declared name cannot hold `--`, so the two never clash.
- A segment holds agent steps, commands and gates: no call, no parallel step, no interactive step (ADR-0043).

## The machines

- The feature machine has one top-level state per step of upstream and of the downstream, a lane being nested in its parallel step, plus `tracking`, `delivering`, `BLOCK` and `done`. The viewer and the CLI match a state on its first path segment.
- An upstream graph that does not deliver has neither `tracking`, `delivering` nor a downstream.
- One ticket machine holds every delivery graph, each as a state of its own. A ticket enters the one its `graph` names (ADR-0028).
- `machines.json` holds one entry per delivery graph under `tickets`, cut from that machine.

## Failures

- `maxFailures` counts each `failed` result a step routes, whatever step it goes to. A `blocked` result, a crash and a change request at a gate count for nothing (ADR-0015).
- In a lane, a change request and a crash with no retry left are failures. The parallel step counts one per join, however many lanes failed (ADR-0066).
- A step has `maxFailures` failures to send through `onFail`: the next one leaves through `onExhausted`.
- A class with no route in `onFail` takes `default`, which is the step itself unless the map sets it.

| When | Whose failures are refilled |
|---|---|
| A step passes | Its own |
| A step leaves through `onExhausted` to a step or `DONE` | Its own |
| `retry` or `allow` from `BLOCK` | The step a human blocked, else the last one exhausted; with a parallel step, those of its lanes too |
| `retry --from <step>` | The parked step's and the named step's ([its rules](failures-and-human-events.md#retry-from-another-step)) |
| A fresh start of the ticket | Every step's |

- A `retry` from `BLOCK` runs again the step the last failure was routed to, or the step a human blocked: for a lane, its parallel step.
- A failed tracking parks in `BLOCK` too, and its `retry` tracks again.

## Crashes

- `maxCrashes` is counted per step, apart from its failures, and starts again each time the step is entered or a human retries it (ADR-0015). A retry that only checks the write scope again leaves it as it is.
- Once it is spent, the step waits in `failed` for a `retry`. In a lane, the crash is a failure of the step instead.

## What a step is told

- The step a failure is sent to receives it in `failures`: `{ step: { id, attempt }, class?, error?, handoffDir?, exhausted? }`. A plain step sends one item, a parallel step one per failed lane.
- A failure that reaches a step through `onExhausted` is marked `exhausted`: the step does its own job instead of fixing it. It stays in the list, before the step's own last failure, while an `onFail` sends that step back to itself (ADR-0015).
- `failures` is emptied when an agent step, a command or a parallel step passes, and replaced when another step sends its own. A gate leaves it, and a lane that passes clears only its own.
- A step never receives the failures of all its earlier attempts (ADR-0015).

## Gates

- `gate.approved` and `pr.merged` leave a gate through `onPass`. In a delivery graph, `pr.merged` also marks the ticket merged.
- `gate.changesRequested` leaves through `onChanges`. Without one, the CLI refuses the event, but at a gate that is a lane: it fails the lane.
- Only the `onChanges` step receives the reviewer's `feedback`, each time it runs, until it passes or a gate is approved or merged. For a gate that is a lane, it is the step the join routes to.
- A gate under `decide-and-log` runs nothing and waits for nothing: it logs an `auto-approval` decision and goes on. It merges nothing.
- A human tells the merge, with `bernard resume --merged` or in the viewer: no adapter watches the forge for it.

## The tickets and their graphs

- The request of the feature's `tickets` step, and of no other, carries `graphs`: for each graph, in the order declared, `{ name, description?, steps, ending }` (ADR-0065).
- Its `steps` are `{ id, scope? }`, breadth first from `start` along the edges. The lanes of a parallel step follow it, a lane that calls a segment as its expanded steps.
- A ticket that names no graph takes the only one there is (ADR-0028).
- A ticket stacks on one unmerged ticket at most. One with more is not started, and the run reports it.
- A `tickets` step that passed fails with the class `invalid-tickets` when the delivery cannot schedule its tickets: none, unless the downstream ends on `report`, a duplicate id, an unknown dependency, a cycle, or a graph missing or unknown. The reason is the `error` of the failure its next attempt receives (ADR-0065).
- Such a failure reruns the step, once its decisions are kept, counted against `maxCrashes`. Once that is spent, it takes the step's `onFail` and counts against `maxFailures`.

## The pipeline of a run

- A run takes the pipeline `--pipeline` names, else `defaultPipeline`. With neither, it asks at a terminal and fails elsewhere, listing the pipelines (ADR-0045).
- `defaultPipeline` is `default` when the config declares no pipeline and sets none.
- The orchestrator receives that one pipeline. No step is routed on its name (ADR-0045).
- The `start` line of the feature's record holds the pipeline and its name, and the trace's `run.pipeline` carries both.
- A resume runs the recorded pipeline, not the config's: a change to a graph applies to the next feature (ADR-0015). It takes no `--pipeline`.
- `bernard sync` warns when the core's default delivery graph changed since the last sync and a pipeline of the project declares graphs that differ from it.

## Where it lives

- `packages/contracts/src/pipeline/pipeline.ts`: the default graphs, the graph of a ticket and the readers of an expanded graph.
- `packages/contracts/src/pipeline/graph-problems.ts`, `upstream-problems.ts` and `lane-problems.ts`: the checks at load.
- `packages/contracts/src/pipeline/segment-call.ts`: the expansion of a call.
- `packages/contracts/src/pipeline/core-pipelines.ts`: the core's pipelines, and the one a config without any gets.
- `packages/orchestrator/src/feature/feature.ts` and `packages/orchestrator/src/ticket/ticket.ts`: the two machines.
- `packages/orchestrator/src/graph/graph-states.ts`, `gates.ts`, `interactive-node.ts` and `parallel-node.ts`: the states of a graph's steps, by kind.
- `packages/orchestrator/src/failure/edges.ts` and `budget.ts`: where a failure goes, and the budget.
- `packages/orchestrator/src/step/node.ts`, `routes.ts` and `history.ts`: a step's crashes and reruns, and its `failures`.
- `packages/orchestrator/src/graph/request-graphs.ts` and `packages/orchestrator/src/ticket/ticket-ref.ts`: the graphs a `tickets` step is told, and the check of its tickets.
- `packages/cli/src/session/machines.ts`, `packages/cli/src/session/resume.ts` and `packages/cli/src/sync/warnings.ts`: `machines.json`, the resume and the warning of `bernard sync`.

## Decisions

- [ADR-0005](../adr/0005-what-drives-the-pipeline.md): an orchestrator outside the agents' sessions runs the pipeline.
- [ADR-0015](../adr/0015-how-a-project-shapes-its-ticket-flow.md): a ticket's flow is a graph of steps the project writes whole.
- [ADR-0028](../adr/0028-several-ticket-flows-in-one-pipeline.md): a pipeline has several graphs, and each ticket names its own.
- [ADR-0043](../adr/0043-how-ticket-graphs-share-segments.md): graphs share segments with named exits, copied at each call.
- [ADR-0045](../adr/0045-named-pipelines.md): a config names its pipelines, over one pool of segments.
- [ADR-0065](../adr/0065-how-the-tickets-step-learns-the-graphs.md): each graph's description routes the tickets, through the request.
- [ADR-0071](../adr/0071-how-upstream-is-written.md): upstream is written like a delivery graph.
