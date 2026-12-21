# How an interrupted run resumes

Accepted, amended by ADR-0021, ADR-0049, ADR-0059, ADR-0060, ADR-0063 and ADR-0067 · 2026-10-21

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

Replay the records. The records become the run's full event log, and a run resumes by replaying them. No state file is stored.

- The record's `log.jsonl` also holds every event that moves a machine besides a step's result: gate decisions, `decide-and-log` ones included, human events (`gate.approved`, `gate.changesRequested`, `pr.merged`, `retry`), and, in the feature's record, the landing of a ticket that merges itself (ADR-0041). The orchestrator appends them and the runner commits them like step results.
- The first line of the `feature/` record holds the pipeline the run started with. A resumed feature replays against it, not against the current config, so it finishes on the graph it started with.
- `bernard resume <feature>` reads the `feature/` record and each ticket's record, from the local branch first and from the remote branch when there is no local one. It folds their lines into fresh machines, then carries on. It fails when the feature has no record.
- A step that was running when the run stopped has no result in the record. It is logged as a crash, counts against `maxCrashes`, and runs again. Amended by ADR-0021: a runner that can find the step, still running or finished, follows it or reads it instead.
- Amended by ADR-0060: an `allow` line, a human event of a ticket, carries the paths its steps may write besides their scope. The replay adds them to the ticket's context and takes the event as a `retry`.
- Amended by ADR-0067: a `retry` line may carry `from`, a run step of the ticket's graph. The replay takes it as the event the live run took.
- Amended by ADR-0049: a `block` line, a human event, can follow a step with no result. The replay leaves that step running for the block to take, and logs no crash.

Where gate pull requests point stays open: it belongs with the forge port.

## Consequences

- `persist()` and `restore()` are deleted.
- `bernard run` refuses a feature that has a record, and suggests `bernard resume`, or `bernard run --fresh` to start again from the base branch: each ticket's working copy goes and its branches are reset to the base, then the feature's branch is reset to the base and force-pushed, record included. Clearing the records alone is not enough: a branch left on an earlier run's commits brings back their code, and misses what the base gained since. Resuming and discarding are always explicit.
- `bernard run <feature> -t <id> --fresh` does the same for one ticket, and the started tickets that depend on it: their working copies and branches are reset to their base branches, and their records are kept, with a `fresh` line recording the start. The earlier attempts stay in the records and in their step folders.
- A ticket's record counts as the feature's, whether or not the feature's record lists the ticket: the runner finds the tickets' records on the branches `ticket/<feature>-*`. A feature's record that lost its `tickets` line, to a rejected push for instance, can no longer leave a ticket's record behind for the next run to append to.
- A ticket's branch carries a commit for each gate decision and human event, besides one per step.
