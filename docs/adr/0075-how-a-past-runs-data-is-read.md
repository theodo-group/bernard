# How a past run's data is read

Accepted · 2026-12-16

## Context

The start of a record holds the whole pipeline of its run, and so does the start of a trace. Both were checked against the schema of today's pipeline. Two changes to how a pipeline is written made the records of 69 of this repo's 71 features unreadable, and hid 19 of its 23 archived runs from the viewer. Projects on the released versions meet the same on their next upgrade.

What the runs did was never in doubt: of those records, only the pipeline was refused. Every result, crash, human answer and review finding in them still reads.

The pipeline will change again: a young factory reshapes it often, and a project's records and traces outlive each shape.

## Criteria

1. **The past stays readable**: an upgrade hides no feature and no run, and loses nothing `optimise` can learn from.
2. **A run never goes on from a guess**: what drives steps knows the exact pipeline it drives.
3. **Nothing to do on upgrade**: a project rewrites no record and runs no command.
4. **Cheap to keep**: changing the pipeline's schema asks for no work on the past.

## Options

- **One strict schema for every reader (today).** A run never goes on from a guess (2), but each change of the pipeline hides the past (1).
- **A migration command.** It rewrites old records into today's shape. A project has to run it (3), each schema change needs its own (4), and it has to invent what the old pipeline did not say, such as an ending that never ran, which a resume would then trust (2).
- **A version in each record, and a reader per version.** Exact for each version (1, 2), with nothing to run (3), but every schema ever released is kept and tested (4), and the records already written carry no version.
- **Loose reading, strict writing.** What only reads takes what it understands of a line and leaves the rest. What goes on from a record requires today's pipeline. A schema change touches neither (1, 3, 4), and a resume still refuses what it does not know (2). Reading without replaying states part of the engine's rules a second time.

## Comparison

| Option | 1. Past readable | 2. No guess | 3. Nothing to do | 4. Cheap to keep |
| --- | --- | --- | --- | --- |
| One strict schema | 🔴 | 🟢 | 🟢 | 🟢 |
| A migration command | 🟠 | 🔴 | 🔴 | 🔴 |
| A reader per version | 🟠 | 🟢 | 🟢 | 🔴 |
| Loose reading, strict writing | 🟢 | 🟢 | 🟢 | 🟠 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Loose reading, strict writing, one rule for the records and the traces: it is the only option that keeps the past readable without asking anything of a project, at the cost of rules stated twice, which a test holds together.

- **What only reads never depends on the schema of the recorded pipeline.** A part of a line it cannot read hides that part, never the line, the feature or the run.
- **Only a resume is strict for the records.** It refuses a pipeline it cannot run, and says how to go on.
- **A trace is only ever read**, so it is always read loosely.
- **No version number decides how a line is read, and no migration rewrites one.**

## Consequences

- A feature must be finished on the version that started it when an upgrade changes the pipeline's schema, or started again from scratch.
- Whether a past feature ended, and which of its steps ran out of attempts, is read from its lines and not from a replay: a test compares both on random runs.
- A figure that old records never held, such as a model or a cost, stays missing, and what shows it says so.
- The readers of the traces follow the rule in a change of their own.
