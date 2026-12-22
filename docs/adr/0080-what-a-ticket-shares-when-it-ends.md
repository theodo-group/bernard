# What a ticket shares when it ends

Accepted · 2026-12-22

## Context

A ticket graph ends on `merge`, `ready-for-review` or `report` (ADR-0056). A ticket that ends on `ready-for-review` is `DONE` once its pull request is ready, while the team has merged nothing yet. ADR-0056 left open how its merge is learned.

Until then, what follows the ticket has nothing sound to start from:

- One unmerged blocker: the dependent stacks on a branch no one reviewed.
- Two unmerged blockers: the dependent never starts. A `DONE` ticket takes no more events, so no command unblocks it.
- The feature's downstream starts once every ticket is `DONE`, so it can make the feature's pull request ready without the code of its unmerged tickets.

The cause is what `DONE` stands for. A ticket produces code, which others get once it is merged, or a learning, which others get from a report. An open pull request shares neither: for the pipeline, it is a side effect.

## Criteria

1. **Never stuck**: a dependency never stops a run in a way only a hand edit unblocks.
2. **The output is shared**: what starts after a ticket, a dependent or the downstream, gets what the ticket produced, and no commit still under review.
3. **Simple run**: few states and rules, on every forge and in the demo with none.
4. **Explicit**: the graph says what a ticket shares and where it waits for a human, checked before the run.
5. **Throughput**: a dependent does not wait days for a review before it starts.

## Options

- **Stack on one unmerged blocker, stop on two (today).** One blocker costs no wait (5), two block the run for good (1). A dependent carries commits under review, and the downstream may miss code (2). The base of a branch depends on when a merge is heard (4), and stacked pull requests need retargeting (3).
- **The same, and Bernard reads the merges.** Two blockers wait for a merge instead of for good (1). The rest is as today (2, 3, 4, 5).
- **Stack on several: the dependent starts from a merge of its blockers' branches.** Nothing waits (1, 5), but the dependent carries the unreviewed commits of several tickets (2), on a branch Bernard has to build and keep up to date as each blocker changes (3).
- **Never stack: dependents and the downstream wait for the merge.** They start with reviewed code (2) and a merge unblocks them (1). The wait comes after `DONE`, where no graph shows it (4) and a change request has no route back. It adds a state, done but not merged (3), and dependents wait for the review (5).
- **End on `ready-for-review` only when nothing follows.** No ticket depends on such a ticket, and the downstream only reports. Nothing waits or misses code (1, 2), but the ending needs two checks of its own (3), and the dependencies are known only during the run (4).
- **A ticket ends on what it shares: `merge` for code, `report` for a learning.** `ready-for-review` is a step like any other. What follows starts from the merge target, with the code that landed and the reports (1, 2), and the stacking rules go (3). The team's review is a gate before `merge`, which the graph shows and the config load checks (4). A dependent that needs the code waits for that review (5).

## Comparison

| Option | 1. Never stuck | 2. Output shared | 3. Simple run | 4. Explicit | 5. Throughput |
| --- | --- | --- | --- | --- | --- |
| Stack on one, stop on two | 🔴 | 🔴 | 🟠 | 🔴 | 🟠 |
| The same, with merges read | 🟠 | 🔴 | 🟠 | 🔴 | 🟠 |
| Stack on several | 🟢 | 🔴 | 🔴 | 🟠 | 🟢 |
| Never stack, wait for the merge | 🟢 | 🟢 | 🟠 | 🔴 | 🔴 |
| `ready-for-review` when nothing follows | 🟢 | 🟢 | 🟠 | 🟠 | ⚪ |
| End on what the ticket shares | 🟢 | 🟢 | 🟢 | 🟢 | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A ticket ends on what it shares. It is the only option that meets the first four criteria. It fails the last one, throughput, but a team that wants speed over a review of each ticket ends its tickets on `merge` and reviews the feature.

- **A ticket ends on `merge` or `report`**, and the config load refuses any other ending. `merge` shares its code, on the merge target. `report` shares what it learned. A feature still ends on any of the three, since nothing in the run follows it.
- **`ready-for-review` stays a step of a ticket graph**, and what comes after it says what the pull request is for:
  - `ready-for-review → human-review (gate) → merge → DONE`: the team reviews the code, then it is shared. Bernard lands the ticket once the gate is approved. When the team merged the pull request itself, `merge` finds the branch landed and passes.
  - `ready-for-review → report → DONE`: the pull request is left to the team, and the pipeline goes on without its code.
- **No ticket stacks.** A dependent starts from the merge target once every ticket it depends on is `DONE` and each one that ends on `merge` has landed. It is given the reports of those that end on `report`.
- **The core's default ticket graph ends on `merge`**: the team reviews once, in the feature's pull request. A pipeline with a pull request per ticket (ADR-0051) has no default, since `merge` would land on the base branch with no human.
- **Bernard hears a merge at the gate that waits for it**, by reading the pull request on the forge: when a run resumes, and while a run goes on with other work. Reading on resume alone would leave a merged ticket's dependents idle while the rest of the run works. A run with nothing left but gates still stops: no process stays up to wait for a human.

## Consequences

- Overturns the clause of ADR-0056 that lets a ticket end on `ready-for-review`, and the stacking that ADR-0022, ADR-0041 and ADR-0051 describe.
- A ticket whose code others need ends on `merge`: what depends on one that ends on `report` gets no code from it.
- The reports have to reach the dependents, which they do not today.
- Approving a gate followed by `merge` lands the code. Where a push rule keeps Bernard off the merge target, the team merges on the forge instead of approving.
- The core's maintenance pipeline, which runs with no one to answer a gate, ends its tickets on `report` after `ready-for-review`, at the cost of one more session per ticket.
- The IDRs of steps and endings, and of branches and pull requests, wait for the code.
