# The orchestrator's work is traced in its working copy's turn

Accepted · 2026-11-20

## Context

Between two sessions, the orchestrator works in the ticket's working copy: it prepares it, takes a checkpoint, checks the write scope, commits the step's result line to the record and pushes. None of it was in the trace. On 2026-11-17, a ticket sat 4 minutes between `step.end implement #2` and `state validate.running`; the viewer said `implement : en cours` with no session, and finding the cause took `ps` on the Mac and over `coder ssh`. The viewer inferred what happened from the gap (`prépare la session`, `enregistre le résultat`), but an inference cannot tell a push waiting for its turn from a hung `coder ssh`, nor see a crash while preparing. The question is what the trace says of that work, where it is emitted, and how the viewer and the OTLP export tie it to an attempt.

## Criteria

1. **Nothing untraced**: every piece of work in a working copy's queue is traced, the feature's included.
2. **The queue apart from the work**: a slow push ahead in the turn is told from a slow connection.
3. **Nothing new to redact**: the trace carries the kind of work, never its script.
4. **Tied to its attempt**: the viewer and the OTLP export put the work before or after the session it surrounds.
5. **One emission point**: no caller can forget it.

## Options

- **Each caller emits its own event** (`placeFor`, `checkpoint`, the record, the push). It meets 2 to 4, but a caller that forgets leaves work untraced, and the git reads and the feature's landing go through other paths (1, 5).
- **`inTurn` emits `work.queued`, `work.start` and `work.end`, carrying the step and the attempt.** One point (1, 5), the queue apart (2), no script (3). But `prepare` runs before `runStep` makes the attempt's id, and a background push outlives the step: the attempt is not known where the work is queued (4).
- **`inTurn` emits them with the working copy and a kind, and readers attribute by time.** The events carry `workId`, `where`, `ticket?` and `kind`, and `work.end` its `error?` and `timedOut?`. Every caller of `inTurn` passes its kind, which the compiler enforces (1, 5). The viewer and the OTLP export place each piece by its actor, the ticket it carries or the feature, and when it was queued, relative to the actor's attempts and states (4).

## Comparison

| Option | 1. Nothing untraced | 2. Queue apart | 3. Nothing to redact | 4. Tied to its attempt | 5. One point |
| --- | --- | --- | --- | --- | --- |
| Each caller emits | 🟠 | 🟢 | 🟢 | 🟢 | 🔴 |
| `inTurn`, with step and attempt | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| `inTurn`, attributed by time | 🟢 | 🟢 | 🟢 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

`inTurn` emits the work, and readers attribute it by time. This amends ADR-0031 and ADR-0048.

- `inTurn({ owner, kind, ticket? }, work)` emits `work.queued` when the work joins the working copy's queue, `work.start` when its turn comes, and `work.end` when it returns or throws, through the runner's `onEvent`. Local and Coder runs share it through `createGitRunner`. A piece carries the ticket it is for, not only its working copy's: under `per-ticket`, a ticket's record is committed in the feature's working copy, and carries the ticket.
- `kind` is one of `prepare`, `checkpoint`, `scope-check`, `restore`, `record`, `push`, `land`, `release` and `other`. A git script past its time limit ends with `timedOut`; a push the remote refuses ends ko.
- Work is ok or ko: no warning, no slow state, no threshold. Work that fails already fails its step.
- One rule attributes a piece to an attempt, `workAttribution` in `@bernard/telemetry`, which both the viewer and the OTLP export run over the trace. A piece belongs to its actor, the ticket it carries or the feature. Queued during a session or after it, it is *après* that attempt, until the actor's next `prepare`, its next state or its next attempt. From that `prepare` on, every piece the actor queues, the other prepares and the checkpoint included, is *avant* its next attempt. A `land`, a `release`, and work queued outside these windows are the run's: the feature lane's in the viewer, children of the run's span in OTLP.
- The OTLP export makes a `work <kind>` span once a piece has ended and its parent is known.

## Consequences

- About 15 events per step, little next to the sessions' logs.
- The viewer's inference of what a step does between sessions goes: the lane chip names the work in flight with its time in the queue or running.
- The attribution rule lives once, and the viewer and the OTLP export agree on it.
- A new kind of work is a new member of the enum, picked at its call to `inTurn`.
