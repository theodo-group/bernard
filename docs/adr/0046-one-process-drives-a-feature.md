# One process drives a feature

Accepted, amended by ADR-0049 · 2026-11-10

## Context

`bernard resume` replays a feature's records and runs again, as a crash, every step that has no result (ADR-0020). That is right after a run stopped, and wrong while it still runs. A ticket can wait at its gate while another ticket's step still runs, and `bernard status` shows the command that answers the gate. Run from a second terminal while the first run goes on, that `bernard resume` starts the busy step again in the same workspace, and two processes drive the same machines and append to the same records.

## Criteria

1. **Safe**: two processes never drive one feature on a checkout, and nothing is written by the one refused.
2. **Self-healing**: a run killed with `kill -9` or a closed terminal leaves nothing a human must delete.
3. **Cheap**: taking the feature costs no network round trip.
4. **Simple**.

## Options

- **A lock file in the checkout's scratch folder.** `<paths.scratch>/locks/<feature>.lock`, holding the pid, created with `link` so that only one process creates it. A holder that is gone is taken over.
- **A lock in the records on the remote.** A record write is a commit and a push, and a failed write is only a warning (ADR-0017): the lock could be lost without a word. A killed run leaves a lock no one can tell is stale. Fails 2 and 3.
- **Wait for ADR-0021's follow.** It would keep the live step, but two processes would still drive the machines and write the records. Fails 1.

## Comparison

| Option | 1. Safe | 2. Self-healing | 3. Cheap | 4. Simple |
| --- | --- | --- | --- | --- |
| Lock file in the scratch folder | 🟠 | 🟢 | 🟢 | 🟢 |
| Lock in the records | 🟠 | 🔴 | 🔴 | 🟠 |
| Wait for the follow | 🔴 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

`bernard run` and `bernard resume` (and, amended by ADR-0049, `bernard block`) take the feature's lock file once the config and the tracker are checked, before they read the credentials or open the runner, and give it back when they end, delivered, stalled or failed, and on the process's exit.

- The process writes its pid and the time it took the feature to a file of its own, then `link`s it to the lock, which fails when the lock exists.
- A lock whose pid is alive (`kill(pid, 0)`, where `EPERM` counts as alive) refuses the command with a non-zero exit, naming the process and saying to answer the run from `bernard status` once it stalls; amended later, a gate's answer goes to the feature's inbox instead (see Consequences).
- A lock whose pid is gone is `rename`d aside before it is read again, so of two processes that find it stale, only one moves it; if the file moved holds a live pid, a third process took the feature in between, and the lock goes back to it. The taker then tries the `link` again.
- A process gives the lock back only while it still holds its pid.

## Consequences

- The lock guards one checkout: two clones, on one machine or two, can still drive the same feature.
- Amended later: a run session takes its lock in the run host's working copy, on Coder a workspace, not the checkout `bernard block` and the viewer run from. Both also ask the run host: `bernard block`, once it holds the checkout's lock, is refused while a run session drives the feature there, naming its process, the run session and the host, and the viewer's Stop signals that process through the run host when the checkout's lock is free; `GET /api/driven` lists it, so the page offers Stop. A feature with no run host to follow, such as no running workspace, counts as driven by nothing, as `bernard status` reads it; a run host that cannot tell who drives the feature refuses the block, and the Stop as `unknown`, while `GET /api/driven` counts it as driving nothing. A run started on the run host between `bernard block`'s check and its record is not seen: that race stays open.
- Amended later: the feature's inbox is how a gate's answer reaches a feature another process drives. While a live process of this checkout holds the lock, `bernard resume` with `--approve`, `--request-changes` or `--merged`, and the viewer's gate buttons, check the answer against the records as a resume would, then write it to `<paths.scratch>/inbox/<feature>/<id>.json`, naming its ticket and gate step, instead of being refused. The process holding the lock takes it within a tick, sends it and records it as `bernard resume` would, and deletes the file; an answer whose gate no longer waits is deleted with its reason in the run's progress. The lock stays the only way to drive a feature: the inbox drives nothing, and any other answer is still refused until the run stalls. A run that ends removes what is left in its inbox, saying each, so a later run never takes a stale answer; an answer written between the writer's lock check and the process's exit is lost that way, with a message, and the human answers again with `bernard resume`. The inbox serves the local run host only: a feature its run session drives on a remote run host, such as a Coder workspace, refuses as before.
- A pid reused by an unrelated process keeps a stale lock held until that process ends; the message names the pid, so a human can tell.
- The lock is local state, outside the records: `bernard status` from another checkout cannot tell a feature is driven.
