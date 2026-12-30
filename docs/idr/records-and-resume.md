# Records and resume

What a record's lines are, who writes and reads them, how secrets stay out, how a run is replayed from them, and how one process at a time drives a feature.

- **A project configures it in**: [Records](../overlay/records.md), which holds the two stores, the layout, what a resume refuses and what a fresh start clears. [Operate a run](../recipes/operate.md) and [Keep a step alive](../overlay/runner.md#keep-a-step-alive-when-the-run-stops) hold the commands.
- **Its words**: [Pipeline](../glossary/pipeline.md).

## The lines of a log

| Line | What it says |
|---|---|
| `start` | The pipeline and its name, with the slug, the tracker key, the input and the version of Bernard the run started with. The feature's first line only |
| `result` | A step's outcome, its usage and its model |
| `scope` | The verdict of a scope check: an outcome, an error or a restart (ADR-0059) |
| `crash` | An attempt with no result, or a tracking that failed, and its error |
| `event` | What a human sent: a gate's answer, an interactive step's end, an answer to decisions, `retry`, `allow`, `block`, `fresh` |
| `decision` | An agent's decision, or a gate its policy approved |
| `tracked`, `landed` | The tracker issue of a ticket, and a ticket whose code landed |

- The tickets are no line of their own: they are in the outcome of the `tickets` step.
- Every line of an actor's record is written in order. The store stamps its time, `at`, which never orders the lines of a log.
- A `result`, `scope` or `crash` line is stored with the files of its attempt, `<step>-<n>/`. When they cannot be packed, the line is stored without them, with a warning.

## Who writes

- Only the process that holds the feature's lock writes its records: a run, a resume, or `bernard block` for its own events.
- A line, an attempt's file or a clear goes through the port, `RecordsPort`. `append` ends once the store holds the line: for `branch`, once it is committed, the push following in the background.
- A line that cannot be written stops the run, and none is written after it (ADR-0063). A push that fails does not: the run goes on, and says so when it ends, unless a signal ended it. `bernard block` and the clear of `--fresh` do fail on it.
- `.pipeline/` is excluded from git in a working copy before each git script of the runner, and is outside every write scope, an allowance included (ADR-0014, ADR-0060).

## Who reads

- A command that reads a run from outside its working copies reads through the port, `RecordReads`: a resume, `bernard status`, the project page, the digest, the maintenance scope and the tracker's check for duplicates.
- A session, and a command of its graph such as `bernard ready-for-review`, read the handoffs in their own working copy.
- What moves a machine reads strictly, with `readRecords`: a resume and `bernard block`. `bernard status <feature>` replays too, and falls back on the loose readers (ADR-0075).
- What only reads takes the loose readers, `parsePast`, `readHistory` and `parseTraceLine`. A part of the pipeline today's schema refuses is left out, never its line, its feature or its run (ADR-0075).
- `bernard status` with no feature, and the project page, read strictly first, then loosely when the lines do not parse. Records that parse and do not replay are unreadable.
- A line whose kind is unknown, or that is no JSON, fails both readers of a record. Only the clear of `--fresh` skips it, and says so. In a trace, that line alone is skipped.
- The `branch` store reads the remote and the clones of this machine, and keeps the furthest log. With no `origin`, the clones alone answer.
- A clone does not answer for a file it once shared with the remote that the remote has since dropped: another machine cleared it.
- No line carries a schema version, and nothing rewrites one (ADR-0075).
- `outcomeOf` a `readHistory` tells which steps of a ticket ran out of failures and whether the feature ended, with no replay. `history-matches-replay.test.ts` compares it with a replay on random runs (ADR-0075).

## Secrets

- A variable the factory reads is declared in a spec beside the code that reads it, secret or not, and the entry point lists every spec (ADR-0042). The secrets of a run are those of every spec, whichever harness and adapters the project uses, and the credential its login got.
- Lines and handoffs are redacted, on the strings and the keys of their JSON (ADR-0042).
- What a session chose is scanned instead, and refused on a match (ADR-0042):

| What | Where | When |
|---|---|---|
| The added lines and the names of an attempt's files | The `branch` store | Before the commit, on the tree it commits |
| The files, their names and the line | The `mongodb` store | Before the transaction |
| The patch of the writes outside a scope, and its paths | The runner | Before it is written |
| The feature's documents and its slug | The runner | Before their commit |

- The staged files are read through a git index of their own: nothing a session staged elsewhere joins them.
- A match stores nothing and stops the run. The error names the file and the rule, never the value.
- The archive of a trace is redacted, then scanned. A match there is a warning, and nothing is archived (ADR-0073). The trace and the logs on the run's machine are neither.

## The replay

- A resume queues the lines of the feature, and of each ticket of its last passed `tickets` step, then runs fresh machines that take them in turn (ADR-0020).
- A step whose next line is its result takes it and starts no session. An `event` is sent once its machine can take it.
- A step with no line is rejoined when nothing ran live before it in this resume, and starts otherwise. One the runner cannot find is recorded as a crash ([rejoin](runner.md#rejoining-a-step)).
- A step whose next line is a `block` or a `fresh` gets neither a result nor a crash: the machine takes that event (ADR-0049).
- A scope check with no line runs live, and is never rejoined.
- An `allow` only widens the scopes on replay: its files were put back before its line was written (ADR-0060).
- The `block` of a feature waits until the tickets it parked have started.

## The lock

- `bernard run`, `resume` and `block` take `<paths.scratch>/locks/<feature>.lock`, a pid and a time, once the config and the tracker are checked and before they read the credentials, the records or open the runner (ADR-0046).
- The holder writes a file of its own, then links it to the lock, which fails when one exists.
- A lock is stale when its process is gone, or started after the lock was taken. It is renamed aside, read again, and put back when it turned out live.
- It is given back when the command ends and on the exit of its process, only by the process it names.
- A command that starts a run session reads the records and checks the credentials without the lock, before the session takes it.
- It guards one checkout. `bernard block` also asks the run host once it holds the lock, and is refused when a run session drives the feature there or when the host cannot tell. A run that starts there between that check and the block's line goes unseen: an accepted race.
- The viewer's Stop signals the lock's process, else the one the run host names. `GET /api/driven` counts a host that cannot tell as driving nothing, but Stop is refused as `unknown`.

## The inbox

- An answer is a file of `<paths.scratch>/inbox/<feature>/`, `{ feature, ticket?, step, event }`, written aside then renamed. Only `gate.approved`, `gate.changesRequested`, `pr.merged` and `retry` go there.
- The sender checks the answer against the records, as a resume would. The process that drives checks it again, against its machines, and is the one that records it.
- It takes one answer a second, once its replay and its writes have settled. One whose step no longer waits on it is deleted, with its reason.
- A run that ends, or that a signal stops, closes its inbox and drops what is left, saying each. `bernard block` does so too, as it takes no answer.
- A run killed with `SIGKILL` or that crashed leaves its answers to the next one.
- A sender that finds it closed goes on as a plain resume, which the lock refuses if it is still held.
- It serves the checkout whose process holds the lock: a feature driven on a remote run host refuses the answer.

## Where it lives

- `packages/contracts/src/record/record.ts` and `recorded-pipeline.ts`: the lines, and the loose reading of a pipeline.
- `packages/contracts/src/record/trace.ts`: the loose reading of a trace.
- `packages/orchestrator/src/record/layout.ts`: where a record and its attempts live.
- `packages/orchestrator/src/record/record.ts`, `replay.ts` and `replayed-events.ts`: the replay.
- `packages/orchestrator/src/history/history.ts`: the reading without a replay.
- `packages/cli/src/records/port.ts` and `records.ts`: the port, and what a run does with a feature that has a record.
- `packages/cli/src/adapters/git/records.ts` and `packages/cli/src/adapters/mongodb/records.ts`: the two stores.
- `packages/cli/src/secrets.ts` and `packages/cli/src/runners/leaks.ts`: the redaction, the scan and the stop on a match.
- `packages/cli/src/processes/lock.ts`: the lock.
- `packages/cli/src/answers/inbox.ts` and `inbox-drain.ts`: the two ends of the inbox.
- `packages/cli/src/answers/block.ts` and `packages/cli/src/viewer/drivers.ts`: who drives a feature, asked from outside.

## Decisions

- [ADR-0020](../adr/0020-how-an-interrupted-run-resumes.md): a run resumes by replaying its records.
- [ADR-0042](../adr/0042-how-secrets-are-kept-out-of-committed-records.md): what the factory writes is redacted, what a session wrote is scanned.
- [ADR-0046](../adr/0046-one-process-drives-a-feature.md): a lock file in the checkout, so that one process drives a feature.
- [ADR-0063](../adr/0063-where-a-runs-records-are-stored.md): records go through a port, to a branch of their own by default.
- [ADR-0075](../adr/0075-how-a-past-runs-data-is-read.md): what only reads is loose, what drives is strict.
