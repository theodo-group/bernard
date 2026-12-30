# Telemetry and the viewer

What a run writes for whoever follows it, where it goes, and how the viewer reads it and drives a run.

- **A project configures it in**: [Telemetry](../overlay/telemetry.md) and [Follow a run](../observability.md), with the OpenTelemetry variables, spans and the project page.
- **What the viewer's pages show and do**: [the viewer's README](../../packages/viewer/README.md).
- **Its words**: [Pipeline](../glossary/pipeline.md).

## The port

- `bernard run`, `resume` and `block` write through `Telemetry`; the viewer reads runs through it (ADR-0031). The entry point wires the adapter.
- `start` takes the run's identity, `{ feature, command, pid, startedAt, startedBy }`, and writes it before any other line (ADR-0061).
- The command opens the run after the feature's [lock](records-and-resume.md#the-lock), before the harness's login, the runner's preparation and the records (ADR-0061).
- A run's writer appends to streams, writes the machines and each actor's snapshot, then has `archive` and `close`.
- The streams are the trace, and each attempt's readable log and raw output. A log line is stamped with its write time.
- An attempt's id is `<where>/<NN>-<step>-<attempt>`. A rejoined attempt gets a new one. A command's log and raw output hold the same lines.

| File of `<dir>/<run>/` | What it holds |
| --- | --- |
| `run.json` | The identity |
| `events.jsonl` | The trace, one JSON event per line |
| `machines.json` | The pipeline's machines |
| `snapshots/<actor>.json` | An actor's latest snapshot, without the pipeline, with what it is `waiting` on |
| `attempts/<where>/<name>.log` and `.jsonl` | An attempt's readable log and raw output |

- A run's name is its UTC start time and a random suffix, so names sort by start.
- A folder is a run when its `run.json` is valid, or its trace holds the `run.start` line of an older Bernard (ADR-0075).
- `run.json`, `machines.json` and the snapshots are written aside, then renamed.

## The trace

- Every line has a `type` and its time, `at`. A line that cannot be written is said once, and the run goes on.
- `run.pipeline` holds the pipeline, its name, the harness and the branch names. `run.end` holds `done`, `stalled`, `failed` or `interrupted`.
- A `run` or `resume` that fails or takes `SIGINT` or `SIGTERM` writes its `run.end`. A killed process writes none.
- `bernard block` writes no `run.pipeline`, and no `run.end` when it succeeds.
- What reads a trace is loose, see [Who reads](records-and-resume.md#who-reads) (ADR-0075).
- The trace and the logs on the run's machine are not redacted as a whole, see [Secrets](records-and-resume.md#secrets).

## The orchestrator's work

- Work done in a working copy's turn is traced: `work.queued`, `work.start` and `work.end` (ADR-0062).
- Each piece has a kind, the working copy and, when it is for one, the ticket. It never carries its script.
- The kinds are `prepare`, `checkpoint`, `scope-check`, `restore`, `record`, `push`, `land`, `release` and `other`.
- A piece ends ok or with its `error`, and `timedOut` past its time limit. A missing branch ends ok.
- One rule, `workAttribution`, places a piece for both the viewer and the OTLP export. Its actor is the ticket it carries, else the feature:

| Queued | It is |
| --- | --- |
| During an attempt's session | after that attempt |
| After it, before the actor's next `prepare`, state or attempt | after that attempt |
| From that `prepare` on | before the actor's next attempt |
| A `land`, a `release`, or outside these windows | the run's: the feature's lane in the viewer, a child of the run's span |

## The OTLP export

- It decorates the run's writer: the adapter gets each trace line first, then the span builder does (ADR-0048).
- It is switched on by the [OpenTelemetry variables](../observability.md#switch-it-on), and the SDK is imported only then (ADR-0048).
- A setup that fails, or a builder that throws, is said once. Neither stops the run.
- `bernard block` exports no spans.
- Spans take the lines' own `at`. The run and feature spans open with the writer, at the identity's `startedAt` (ADR-0061).
- A ticket's and an attempt's span are exported as they open, and again as they end.
- No attribute comes from a prompt, a handoff, an output or an error's message (ADR-0042).
- The closing of a run waits 5 s for the last spans, and says when it gives up on them. A signal or a failure ends the open spans as errors.

## The archive

- The `branch` adapter is the `jsonl` one, plus `archive` (ADR-0073). `jsonl` archives nothing.
- A run is archived once, after its `run.end`, so a successful `bernard block` is not.
- The archive is armed once the harness's login passed: a run that fails at the login is not archived.
- It commits `run.json`, `events.jsonl`, `machines.json` and `snapshots/` under `<run>/`, never `attempts/`.
- Each file is redacted in its parsed values, then the staged files are scanned: a match refuses the commit (ADR-0042).
- The commit is made in `<scratch>/runs-archive/<feature>`, and pushed when the project has a remote.
- It has 2 min, and 30 s after a signal. A failure is a warning, and leaves the exit code as it was.
- The order at the end of a run is: write `run.end`, archive, then release or stop the working copies (ADR-0073).
- With `branch`, `bernard view` restores a run whose folder is missing or has no end, every 30 s, from a bare clone, `runs-archive/view`. It pushes nothing.

## The Coder workspace of a delivered run

- A run hosted in its feature's workspace deletes it only once its trace is archived (ADR-0073).
- A detached process waits for the orchestrator to exit, then 3 s, then runs `coder delete`. It logs to `<scratch>/release-<workspace>.log`.
- With no archive, the workspace is kept. A run driven from outside it deletes it at once.
- The run knows it is hosted there from `CODER_WORKSPACE_NAME`.

## The viewer's server

- `bernard view` serves the built page, the documentation site under `/docs/` and the API, on `127.0.0.1`.
- It answers only a `Host` of `localhost:<port>` or `127.0.0.1:<port>`.
- The viewer's package imports no CLI code: the CLI hands its server the telemetry, `actions`, `readProject` and the export (ADR-0050, ADR-0072).
- The run pages read the telemetry. The project page and its export read the [records](records-and-resume.md), through `readProject` (ADR-0072).
- The records are read once per reading. A new reading reads them again, and so does the next request after one that failed.
- Streams are server-sent events, from their first line, then live. The trace of an ended run is one JSON answer.
- `driven` keeps each answer of a run host 10 s.
- A failure to read is answered with a fixed message, never with its text. A bad request (`400`) and a refused action (`409`) say why, and each feature the project page leaves out has its reason (ADR-0072).
- `bernard view` also copies the runs of running Coder feature workspaces into its runs folder, every 2 s.
- `pnpm dev:viewer` has simulated actions and a fixture project.

| Route under `/api/` | What it answers |
| --- | --- |
| `factory`, `runs` | The version and user, the run list |
| `runs/:run/trace`, `machines`, `snapshots` | One run's files, through the port |
| `runs/:run/attempts/:where/:name/log`, `subagents` | An attempt's log, and the subagents read from its raw output |
| `project`, `project/interventions.csv` and `.html` | The project page, and its export |
| `actions`, `tracker-issues`, `launches`, `driven` | What the page may start, and what goes on |
| `run`, `resume`, `stop`, `launches/:launch/dismiss` | `POST` only |

- A `POST` needs the viewer's own `Origin` and a JSON body. Bodies are parsed with Zod (ADR-0040, ADR-0050).

## The run list

- A `block` run is not listed. A resume links to the latest earlier `run` or `resume` of its feature that traced its pipeline or is preparing (ADR-0061).
- A run with no `run.end` is `interrupted` when resumed, silent for 15 min, or stopped by the viewer and no longer driven.
- Else it is `running` once it has a `run.pipeline`.
- Before that, it is `preparing` while a process of its pid drives the feature, else `interrupted`.
- The run host is asked who drives a feature too, so a run in a Coder workspace can show as `preparing`.

## Driving a run

- An action starts `bernard run` or `resume` in the feature's run session, after the same preflight, with no prompt (ADR-0050).
- `run` refuses a feature that has a record, unless `fresh`. `resume` refuses an event the records do not wait on.
- A gate's answer for a feature driven from this checkout goes to its [inbox](records-and-resume.md#the-inbox), and starts nothing.
- The waits shown are the snapshots' `waiting`, which the run writes by the rules of `bernard status` (ADR-0050).
- A launch ends once a run of its feature, shown on its page, lists the pid of its process (ADR-0061). It fails when that process ends first. Its log is the feature's `progress.log`.
- At a terminal, `bernard view` logs in to the harness as it starts, unless it is `pi`. The page never asks for a credential.
- Stop names a feature, never a pid, and is refused as `idle` when no process drives it. See [the lock](records-and-resume.md#the-lock).

## Machine usage

- On the Coder and local runners, a meter runs beside each attempt (ADR-0076). [What it counts](../observability.md#an-attempts-machine-usage).
- The launch script exports `BERNARD_ATTEMPT`, which marks the attempt's processes.
- The sampler takes the first meter whose probe passes: `pss-smaps`, `footprint`, then `windows-private`, whose probe is off.
- It samples every 2 s and once after the command, and keeps the peak in the step folder, `usage.peak`, with `usage.method`.
- The CPU time is the children line of the shell's `times`, in `usage.cpu`.
- A figure that cannot be read is absent. `machine` (`runner`, `platform`, `method`) goes with a figure only (ADR-0076).

## Where it lives

- `packages/telemetry/src/telemetry.ts` and `jsonl.ts`: the port and the folder.
- `packages/contracts/src/record/trace.ts`, `run-identity.ts`, `snapshot.ts` and `usage.ts`: what is written.
- `packages/telemetry/src/work-attribution.ts`, `otlp.ts`, `span-export.ts` and `spans/spans.ts`: the attribution and the export.
- `packages/telemetry/src/runs/`: the run list.
- `packages/cli/src/runners/git/turns.ts`: the work events.
- `packages/cli/src/session/session.ts` and `run/end.ts`: a run's writer, its end and its archive.
- `packages/cli/src/adapters/git/run-archive.ts` and `run-archive-reads.ts`: the branch.
- `packages/cli/src/adapters/coder/host-release.ts`: the delete of a workspace.
- `packages/viewer/server/` and `shared/`: the API and the types of what it is handed.
- `packages/cli/src/viewer/` and `project-page/`: the actions and the project page.
- `packages/cli/src/runners/meter/` and `runners/supervised-attempt.ts`: machine usage.

## Decisions

- [ADR-0031](../adr/0031-how-the-run-viewer-reads-its-runs.md): the viewer is in the core and reads runs through a telemetry port.
- [ADR-0048](../adr/0048-how-a-run-reaches-an-opentelemetry-backend.md): an OTLP decorator, switched by the standard variables.
- [ADR-0050](../adr/0050-how-the-viewer-drives-a-run.md): an actions object handed to the server, waits in the snapshots.
- [ADR-0061](../adr/0061-a-run-is-visible-from-its-launch.md): the run's identity is given to `start`.
- [ADR-0062](../adr/0062-the-orchestrators-work-is-traced-in-its-working-copys-turn.md): work is traced in its turn, and attributed by time.
- [ADR-0072](../adr/0072-how-the-project-page-reads-the-records.md): the project page reads the records through an injected function.
- [ADR-0073](../adr/0073-where-a-runs-trace-outlives-its-host.md): a trace is archived on a branch before its host goes.
- [ADR-0076](../adr/0076-how-an-attempts-machine-usage-is-measured.md): a sampler beside the command, one meter per platform.
