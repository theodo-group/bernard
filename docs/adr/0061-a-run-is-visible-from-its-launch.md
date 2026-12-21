# A run is visible from its launch

Accepted · 2026-11-19

## Context

The viewer named a run's feature from the `run.start` line of its trace, written once `startFeature` or `resumeFeature` had run. A run that waited on `runner.prepare`, the records or a Coder workspace, a wait of minutes, was invisible, and the launch the viewer kept for it (ADR-0050) matched the run by the time it started, which a run opened at a terminal could take. The question is where "this run exists" lives, and what ends a launch.

## Criteria

1. **A run is visible from its launch**: from the moment its process opens it, before the harness's login, the runner's preparation and the records.
2. **One source of truth**: the viewer names a run from the telemetry port (ADR-0031), not from a trace it scans, and not from a map of its own.
3. **A launch is found by what is certain**: the process the viewer started, not a time.
4. **Simple**: a small change to the port and the trace.

## Options

- **Write `run.start` earlier.** The CLI traces it before `harnessOf` and `runner.prepare`. It meets 1, but the trace has no folder to hold a line yet, and the feature and the pipeline are still on one line, the pipeline being known only after the records are read (1, 4).
- **The viewer's launch map names the run until its trace starts.** The viewer keeps the feature of each launch. It fails 2: two sources name a run, and a run started at a terminal stays invisible.
- **The run's identity is an argument of the port's `start`.** `Telemetry.start(identity)` writes `run.json` (feature, command, pid, start time) before anything slow, `runs()` reads it back, and the trace keeps only the pipeline, in `run.pipeline`. It meets 1 and 2, and gives a launch a pid to match (3).

## Comparison

| Option | 1. Visible from launch | 2. One source | 3. Found by pid | 4. Simple |
| --- | --- | --- | --- | --- |
| `run.start` earlier | 🟠 | 🟢 | 🔴 | 🟠 |
| The launch map names it | 🟢 | 🔴 | 🟠 | 🟢 |
| Identity in `start` | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The run's identity is an argument of the port's `start`. This amends ADR-0031, ADR-0045, ADR-0048 and ADR-0050.

- A **run identity** is `{ feature, command, pid, startedAt }`, `command` being `run`, `resume` or `block`. `bernard run`, `resume` and `block` open the telemetry with it right after the feature's lock, before the harness's login and `runner.prepare`.
- The `jsonl` adapter writes `run.json` in the run's folder, aside then renamed, before any trace line. A folder without a valid `run.json` is not a run.
- `run.start` is replaced by `run.pipeline`, which holds the pipeline's name, the pipeline and the harness; `feature` and `resumed` leave the trace.
- A run with no `run.pipeline` yet, not ended and not silent, is `preparing`. The viewer lists it under its feature, with its latest `environment` event. A `block` run is not listed.
- A resume links to the latest earlier run of its feature by `command`, not by a `resumed` flag.
- A launch ends once a run its feature's page shows, `preparing` or with its pipeline, lists the pid of its process and its feature, not by a time. A run whose driver the viewer cannot see, as a Coder workspace holds its lock, shows once its pipeline is traced.
- The OTLP root and feature spans open when the run opens, at the identity's `startedAt`.

## Consequences

- A run written before has no `run.json`: the viewer does not list it, and the fixtures that hold old runs are rewritten. Nothing is kept for the old format (CLAUDE.md, _Project stage_).
- A run that crashes in `prepare` ends `failed`, with its error.
- Every adapter of the telemetry port implements the identity.
