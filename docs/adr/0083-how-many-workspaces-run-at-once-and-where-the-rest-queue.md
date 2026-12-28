# How many workspaces run at once, and where the rest queue

Proposed · 2026-12-28

## Context

Nothing limits the workspaces a person's runs hold at once. A feature starts all its ready tickets together, and each feature's run knows nothing of the others: the machine, or a Coder server's quota, is the only limit, and it is reached by failing. Measured on past runs, a feature's workspace is light while it plans and splits tickets, and as heavy as a ticket's while it runs the final tests or fixes the CI. A busy ticket takes 2 GB or more and about a core. Features wait on their tickets, so a limit that lets features fill every slot would leave the tickets nothing to run in, for ever.

## Criteria

1. **Load bounded**: the workspaces running at once across all of one person's features never go much over a number they choose.
2. **No deadlock**: features can never fill the limit and wait on each other's tickets.
3. **No idle capacity**: a feature alone may use the whole machine.
4. **Simple**: few settings, and one place where the wait happens.
5. **Hosted anywhere**: it works for runs on a machine and for runs hosted in Coder workspaces, with no server to add (ADR-0047).

## Options

- **One limit, with a part reserved for tickets.** A workspace of a feature or of a ticket takes one slot while it runs. A feature starts only while the features hold at most the limit minus the reserve, and a ticket starts on any free slot. Bounded (1), no deadlock (2), a lone feature uses every slot for its tickets (3), one setting (4).
- **A limit for features, another for tickets.** Bounded (1) and no deadlock (2), but the slots no feature uses are lost to tickets (3 🔴), and there are two settings (4 🟠).
- **A limit for features, another for the tickets of each.** The load is the product of both (1 🟠), and a feature alone cannot use the machine (3 🔴), with two settings (4 🟠).

On where the wait lives, the second decision of this record: in the **runner**, just before a workspace is created or started, rather than in the feature machine that starts tickets. The machine keeps starting every ready ticket, and one place covers a first start, a retry and a resume (4). The count comes from what the runner can see from anywhere: Coder's own list of the person's running workspaces, and, on a machine, a claim per slot tied to the process that holds it, which a dead process frees (5). A central queue server would order runs strictly, but it is one more thing to host (4 🔴, 5 🔴).

## Comparison

| Option | 1. Load bounded | 2. No deadlock | 3. No idle capacity | 4. Simple | 5. Hosted anywhere |
| --- | --- | --- | --- | --- | --- |
| One limit with a reserve | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| Limit for features, another for tickets | 🟢 | 🟢 | 🔴 | 🟠 | 🟢 |
| Limit for features, another per feature | 🟠 | 🟢 | 🔴 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

One limit on the running workspaces of a person on a project, with a reserve for tickets: a third of the limit rounded down, at least one. It is the only option that bounds the load, cannot deadlock and still lets one feature use the whole machine, with one setting. A workspace that waits for a slot queues; a stopped workspace holds none, so a ticket waiting on a human frees its slot and queues again once answered.

The queue is the runner's, and each holder keeps its own: a ticket's wait is held by its feature's run, which stays alive, and a launch's wait by whoever launched it. Two runs reading the last free slot at once may go one over on Coder, which is accepted and documented; on one checkout, launches take turns, so features never fill the reserve that way. The order between features on Coder is not guaranteed; within one run it is first in, first out.

## Consequences

- The limit is a count of 1 per workspace today. It can later become a load budget where a workspace weighs what was measured (ADR-0076), without moving the queue.
- The reserve makes the smallest sensible limit 2.
- A run hosted on Coder does not read the machine's local settings: its launch hands the limit over.
- A new state, queued, appears beside running and waiting; traces of past runs stay readable (ADR-0075).
- The rules (setting, states, files, messages) go in the IDR of steps and endings and in the runner guide.
