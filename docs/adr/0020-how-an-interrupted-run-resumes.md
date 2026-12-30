# How an interrupted run resumes

Accepted · 2026-10-21

## Context

ADR-0017 committed each ticket's record on its branch, but left resuming an interrupted run open: nothing stores the machines' state, and a stopped run starts again from scratch. `persist()` saved XState's snapshot of the whole feature machine, which depends on XState's internals and on the state ids, and nothing ever wrote it to a file.

## Criteria

1. **Resumes an interrupted run**: nothing stores the machines' state, and a stopped run starts again from scratch.
2. **Independent of XState**: a snapshot depends on XState's internals and on the state ids, ties the record to XState's version, and needs migrations.
3. **One source of truth**: a state file repeats what the log already says, and the two can disagree.
4. **Resumes without a remote**: a run without an upstream branch must still resume on the machine that ran it.

## Options

- **XState's snapshot, split per actor.** It ties the record to XState's version and to the state ids, and needs migrations (2).
- **Replay the records.** The records become the run's full event log, and `bernard resume <feature>` folds their lines into fresh machines, then carries on (1, 2). No state file is stored (3). It reads each record from the local branch first and from the remote branch when there is no local one (4).
- **A state file the factory owns, written after each step.** It repeats what the log already says, and the two can disagree (3).
- **Read the records from the remote only.** A run without an upstream branch could not be resumed on the machine that ran it (4).

## Comparison

| Option | 1. Resumes | 2. Independent of XState | 3. One source of truth | 4. Without a remote |
| --- | --- | --- | --- | --- |
| XState's snapshot, per actor | 🟢 | 🔴 | ⚪ | ⚪ |
| Replay the records | 🟢 | 🟢 | 🟢 | 🟢 |
| A state file the factory owns | 🟢 | 🟢 | 🔴 | ⚪ |
| Records from the remote only | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Replay the records. They become the run's full event log, and a run resumes by folding them into fresh machines, then carrying on. No state file is stored.

- **The record holds every event that moves a machine**, not only the results of the steps: what a human decided, and what a policy decided in their place.
- **A resumed feature runs the pipeline it started with**, which its record holds, not the current config's: it finishes on the graph it started with.
- **A step that was running when the run stopped has no result.** It is a crash, counted as one, and runs again, unless the runner can find it, still running or finished (ADR-0021), or a human blocked it (ADR-0049).
- **Resuming and starting over are both explicit.** A run refuses a feature that has a record, rather than guess which one the human wants.

## Consequences

- Every new event of a machine needs its line in the record, and its place in the replay.
- Starting over resets the branches as well as the records: a branch left on an earlier run's commits would bring back their code, and miss what the base gained since.
- A ticket's record counts as the feature's whether or not the feature's record lists the ticket, so one whose listing was lost is never left behind for the next run to add to.
