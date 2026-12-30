# The scope check is a step of its own

Accepted · 2026-11-19

## Context

The write scope check ran inside the step's actor, after the session (ADR-0014). A git call of the check that timed out or failed threw, and the throw was a crash of the step: the agent ran again, though its session had passed, and nothing said why. A crashed step also reran under the attempt number of the one that crashed (ADR-0058).

## Criteria

1. **A passed session is not rerun**: a git failure in the check must not cost another session.
2. **Works across runs**: a check left unfinished is finished by `bernard resume --retry` from the record alone (ADR-0020).
3. **A failure is visible**: a check that keeps failing says so, with the git error, and is not counted as a crash.
4. **Happy path stays cheap**: no git call is added when nothing fails.

## Options

- **Keep the check in the session's actor, and retry it there.** A check that keeps failing still crashes and reruns the session (1), and nothing in the record tells the check from the session (2).
- **A step of its own, recorded.** The session's result is recorded with the checkpoint and `scopeCheck: 'pending'`; the check follows, tried three times under 60 s each, and its end is a `scope` line of its own, holding the checked outcome, the git error, or a restart (1, 2, 3). Only a retry asks whether the checkpoint still exists (4).
- **Skip the check when git fails.** The scope is no longer enforced (ADR-0014's criterion 1).

## Comparison

| Option | 1. No session rerun | 2. Across runs | 3. Visible | 4. Cheap |
| --- | --- | --- | --- | --- |
| Retry inside the actor | 🔴 | 🔴 | 🟠 | 🟢 |
| A step of its own, recorded | 🟢 | 🟢 | 🟢 | 🟢 |
| Skip the check | 🟢 | ⚪ | 🔴 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The scope check is a step of its own, recorded. The session's result is recorded as pending the check, and the end of the check has a line of its own. A check whose git calls keep failing blocks the step with the git error and holds the session's outcome: a human's `retry` checks again and routes the outcome the first run would have, with no second session.

A `blocked` outcome is checked and restored like any other, and stays blocked.

## Consequences

- A failure of the check is a block, not a crash, and spends no attempt.
- A resume replays a settled check without touching git (ADR-0020).
- When the state the step started from is gone, the check cannot be made: the step runs again.
- A person's edit outside the scope between the block and the retry is restored by the retry.
