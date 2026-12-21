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

The scope check is a step of its own, recorded. A step with a write scope runs its session, which records its result as pending the check; the check then runs, and a `scope` line records its end. A check whose git calls keep failing blocks the step with the git error, holding the session's outcome: `bernard resume --retry` checks again and routes the outcome the first run would have, with no second session. When the checkpoint is gone the step runs again, as a new attempt. A crash of the session still reruns it, as the next attempt (ADR-0058).

## Consequences

- ADR-0014's "A crashed run is checked before it is retried" no longer holds: a failure of the check is a block, not a crash. A blocked outcome is now checked and restored too, and stays blocked.
- ADR-0020: a record holds `scope` lines, and a resume replays a settled check without touching git.
- An attempt: a crash counts as one; a block of the check does not.
- ADR-0060: a blocked step's writes outside the scope are restored and kept as a patch, like a failed step's, so an allowance puts them back; a block of the check restores nothing, and an allowance only widens the scope.
- A person's edit outside the scope between the block and the retry is restored by the retry.
