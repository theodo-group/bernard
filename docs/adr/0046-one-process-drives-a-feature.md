# One process drives a feature

Accepted · 2026-11-10

## Context

`bernard resume` replays a feature's records and runs again, as a crash, every step that has no result (ADR-0020). That is right after a run stopped, and wrong while it still runs. A ticket can wait at its gate while another ticket's step still runs, and `bernard status` shows the command that answers the gate. Run from a second terminal while the first run goes on, that `bernard resume` starts the busy step again in the same workspace, and two processes drive the same machines and append to the same records.

## Criteria

1. **Safe**: two processes never drive one feature on a checkout, and nothing is written by the one refused.
2. **Self-healing**: a run killed with `kill -9` or a closed terminal leaves nothing a human must delete.
3. **Cheap**: taking the feature costs no network round trip.
4. **Simple**.

## Options

- **A lock file in the checkout's scratch folder.** `<paths.scratch>/locks/<feature>.lock`, holding the pid, created with `link` so that only one process creates it. A holder that is gone is taken over.
- **A lock in the records on the remote.** A record write is a commit and a push, and one can fail: the lock could be lost. A killed run leaves a lock no one can tell is stale. Fails 2 and 3.
- **Wait for ADR-0021's follow.** It would keep the live step, but two processes would still drive the machines and write the records. Fails 1.

## Comparison

| Option | 1. Safe | 2. Self-healing | 3. Cheap | 4. Simple |
| --- | --- | --- | --- | --- |
| Lock file in the scratch folder | 🟠 | 🟢 | 🟢 | 🟢 |
| Lock in the records | 🟠 | 🔴 | 🔴 | 🟠 |
| Wait for the follow | 🔴 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A lock file in the checkout's scratch folder. Whatever drives a feature, or writes in its records from outside, takes the feature's lock before it reads the credentials or touches a working copy, and gives it back when it ends.

- **Taking the lock is atomic**: of two processes, one gets it.
- **A lock whose process is gone is taken over**, with nothing for a human to delete, and two processes that find it stale cannot both take it.
- **A process that finds the feature driven does not drive it**, writes none of its records, and is told which process does.
- **A process gives back only a lock it still holds.**

## Consequences

- The lock guards one checkout: two clones, on one machine or two, can still drive the same feature.
- A pid can be reused by an unrelated process, so a live pid alone does not prove that the holder is still there.
- The lock is local state, outside the records: another checkout cannot tell from it that a feature is driven.
- A human who wants to act on a feature under way needs a way in that is not a second process driving it.
