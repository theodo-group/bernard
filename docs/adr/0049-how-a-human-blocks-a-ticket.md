# How a human blocks a ticket

Accepted · 2026-11-13

## Context

A human sometimes sees that a ticket, or the whole feature, must stop whatever the run is doing: a step goes the wrong way, a dependency changed, a decision is pending elsewhere. Until now the only parked states came from the run itself: a step's `blocked` result, open questions, exhausted failures. A human could answer what waited (`bernard resume`, ADR-0020) but not park what did not.

The step node's `blocked` child only exists for steps that run a skill. A gate, an interactive upstream step and a pull-request review are not step nodes, yet a human must be able to block them too. A block must also survive a resume: the records are the run's event log (ADR-0020), and a block interrupts a step that has no result line. Last, a block comes from a human at a terminal while a process may drive the feature, and ADR-0046 allows one process per feature on a checkout; no channel to a running process exists, and `bernard mcp` and the viewer will need to call the same operation.

## Criteria

1. **Parks from every state**: a running step, a failed one, one waiting on a human or on answers, a gate, an upstream step, delivery.
2. **Replays from the records**: a block is one more line of the log, and a resumed run finds the actor parked with no `diverge`.
3. **Safe with ADR-0046's lock**: no second process drives a feature, and no record is written by the one refused.
4. **One code path**: the CLI and `bernard mcp` call the same function.
5. **Simple**: no new channel, no new lock rule.

## Options

- **A `block` event for the step node's `blocked` child only.** It reuses the existing parked state and its `retry`. A gate, an interactive upstream step and a pull-request review are not step nodes, so a block would be refused there (1).
- **One parking state per machine.** The ticket's `BLOCK` always exists and the feature gets one. Every step state takes `block` and targets it, a gate included, with no change of its own. `retry` leaves it for the step it parked, from scratch. A block is a `block` line in the record; the recorder lets a step with no result take it on replay (1, 2). A feature block is fanned out by `FeatureRun.send`, which writes it to the feature's record and to each ticket's own record, since each record replays on its own (2).
- **A lock-free signal to the running process.** It would block a step that runs now, but needs a channel to the process that nothing in the factory has, and writes records from two processes (3, 5).
- **A command over the lock.** `bernard block` takes the feature's lock like `resume`, replays the records on an idle runner, sends the event and returns. It drives nothing. A second process is refused, naming the one that drives the feature (3, 4, 5).

## Comparison

| Option | 1. Every state | 2. Replays | 3. Lock | 4. One path | 5. Simple |
| --- | --- | --- | --- | --- | --- |
| Step node's `blocked` child only | 🔴 | 🟠 | ⚪ | ⚪ | 🟢 |
| One parking state per machine | 🟢 | 🟢 | ⚪ | 🟢 | 🟠 |
| Lock-free signal to the process | 🟢 | 🟠 | 🔴 | 🟠 | 🔴 |
| Command over the lock | ⚪ | ⚪ | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Two decisions. The first two options tell how a machine parks, the last two how the event reaches it.

- **One parking state per machine.** Every step state takes `block` and goes there, a gate included. A block is not a failure, and `retry` leaves the state for the step it parked.
- **A block of the feature is recorded in each ticket it parks too**, as each record replays on its own (ADR-0020). It holds back the tickets that did not start.
- **A command over the lock.** `bernard block` takes the feature's lock as a resume does (ADR-0046), replays the records, sends the event and drives nothing. While another process drives the feature it is refused, naming that process.
- **The reason is required**: whoever revives the ticket reads it.

## Consequences

- A human blocks a feature whose run is stopped or stalled. A running one has to be stopped first.
- A `block` line may follow a step with no result, and the replay takes it instead of logging a crash.
- A step parked while its session ran starts over: what the session had begun is not resumed.
