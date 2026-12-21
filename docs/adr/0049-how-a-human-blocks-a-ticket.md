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

One parking state per machine, a record-level fan-out for a feature block, and a command over the lock. The first and last options are not alternatives of each other: the first two tell how a machine parks, the last two how the event reaches it.

- `HumanEvent` gains `block`, with a reason, and with the tickets it parks when it is the feature's. `BLOCK` always exists in a ticket's machine and is added to the feature's. Every step state, a gate included, takes `block` and targets it; a ticket already in `BLOCK` keeps the reason it has. A block is not a failure: it counts none, and `retry` refills the failures. Where the step was running, the block adds a `blocked` attempt, so the next run is attempt `n+1` and its handoff directory stays unique.
- A feature block parks an upstream step, or, while delivering, holds the feature: no ticket starts, and the tickets that run, are not done and are not parked are parked with it. A ticket blocked by hand before stays as it is, and `retry` of the feature revives the tickets it parked, not that one.
- Replay: a `block` line follows the step it interrupted, which has no result. The recorder lets that step stay running, as `observing` does, so the block is delivered to it. When a block lands on a live session, the recorder drops the session's late result and records no crash. The runners stop the harness process on the `signal` the step node passes them, when they can.
- `bernard block <feature> [-t <ticket>] --reason "<why>"` is a command of its own, not a flag of `resume`. The reason is required and not blank. It is built on the pieces of `resume`: the lock, the records, `refusal`, `observing`, `FeatureRun.send`. It drives nothing. It refuses a ticket that is done, not started or already blocked by a human, and a feature with nothing left to block.
- A second process is refused by the lock, naming the one that drives the feature, with `stop that process, or wait for it to stall`. A human blocks a feature whose run is stopped or stalled; blocking a running one waits for the viewer or `bernard mcp`.

## Consequences

- Amends ADR-0020: a `block` line is a human event that follows a step with no result line, and the replay takes it instead of diverging or logging a crash. The log also holds the tickets a feature block parked, in the event.
- Amends ADR-0046: `bernard block` takes the lock like `bernard run` and `bernard resume`. The rules of the lock are unchanged.
- Amended later: holding the checkout's lock, `bernard block` also asks the run host and is refused, with nothing recorded, while a run session drives the feature there, naming its process, the run session and the host, with `stop it, or wait for it to stall`.
- `bernard mcp` and the viewer's Block button call `block()`, and need only a way to reach the process that drives the feature.
- The feature's record and each ticket's carry a feature block, a line twice written, so each replays on its own.
- A parked step restarts from scratch: an interactive or `generate` upstream step restarts from its first state, the review pull request of a `generate` step included.
- A parked step is a `blocked` issue in the tracker, as for a park on a retry.
