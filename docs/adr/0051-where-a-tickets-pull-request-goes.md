# Where a ticket's pull request goes

Accepted, amended by ADR-0055, ADR-0056 and ADR-0063 · 2026-11-16

## Context

A ticket's branch is cut from its feature's branch and its pull request targets it (ADR-0029, ADR-0022). The ticket's record is committed on the ticket's branch (ADR-0017), and the feature's pull request to the base branch is opened by Bernard (ADR-0041). Teams that review each ticket on its own read in the ticket's pull request the feature's plan and records it was cut after, and the feature's pull request repeats every ticket's code. They want a ticket's pull request to hold the ticket's code only, aimed at the base branch.

## Criteria

1. **A pull request holds one change**: the ticket's code, with no record, plan or report in it.
2. **`per-feature` is untouched**: the default behaves as it does today.
3. **Records stay recorded**: a resumed run and `bernard status` still read every record, and nothing leaks into a ticket's branch.
4. **A gate and a self-merging ticket keep their meaning** (ADR-0015, ADR-0041): the team merges a gated ticket's pull request, and a ticket with no gate lands by itself.
5. **Nothing without a consumer**: no new port (ADR-0013).

## Options

- **A setting on `delivery`, `pullRequests: 'per-feature' | 'per-ticket'`, default `per-feature`.** Part of the `Pipeline`, so recorded in its `start` line and replayed on resume (ADR-0020). Meets 1 to 5.
- **A setting at the top of the pipeline, or of the config.** Meets the same criteria, but the setting is about how tickets are delivered, and a project's pipelines differ (ADR-0045).
- **Keep per-feature and filter the diff on the forge.** No forge shows a diff without the records, so fails 1.
- **Ignore the record with `.gitignore`.** Hides the feature's own record from `git add` in every worktree, so fails 3.

## Comparison

| Option | 1. One change | 2. `per-feature` untouched | 3. Records stay recorded | 4. Gate and merge keep meaning | 5. No consumer-less port |
| --- | --- | --- | --- | --- | --- |
| A setting on `delivery` | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| A setting on the pipeline or config | 🟠 | 🟢 | 🟢 | 🟢 | 🟢 |
| Filter the diff on the forge | 🔴 | 🟢 | 🟢 | 🟢 | 🔴 |
| Ignore the record | 🟢 | 🟢 | 🔴 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A setting on `delivery`, and four decisions behind it.

1. **Setting and default.** `delivery.pullRequests` is `per-feature` or `per-ticket`, `per-feature` by default. It is part of the `Pipeline`, so a resumed run replays it from the record's `start` line.
2. **Ticket branches and pull requests against the base branch.** Under `per-ticket`, an unstacked ticket starts from the pipeline's `baseBranch` and its request carries it as its `baseBranch`, so its pull request targets it. A stacked ticket keeps its blocker's branch; a ticket spawned once its blocker merged is unstacked, so it starts from the base branch. The orchestrator learns a merge when a ticket ends, so a ticket already stacked is not retargeted by it. `stackedTooMuch`, `unmerged` and the `merged` tracking are unchanged.
3. **Records on the feature branch.** The ticket's record, and the feature's upstream documents and reports, stay on the feature's branch, whose own pull request to the base branch holds nothing else. The ticket's branch holds no record: `bernard pull-request` refuses one, naming the files. The runner commits a ticket's record through the feature's working copy.
4. **Landing and retargeting.** A ticket that merges itself under `per-ticket` lands on the base branch, its merge target is its `baseBranch`, and its dependents start from the base branch once `ticket.landed`, and never stack. `runner.land` receives the target. The factory pushes the base branch only for such a ticket, which is the graph's explicit choice (no gate after `pull-request`). A stacked ticket's pull request stays on its blocker's branch until the forge retargets it when the blocker's branch is deleted on merge: no forge-side watcher.

## Consequences

- Amends ADR-0029: a ticket's branch may start from the base branch, and its record is on the feature's branch.
- Amends ADR-0041: a ticket that merges itself lands on the base branch under `per-ticket`.
- ADR-0022: a ticket's `baseBranch` is the pipeline's base branch under `per-ticket`.
- `bernard pipeline` prints the setting under each pipeline.
- A protected base branch is the point of `per-ticket`: the team merges each ticket's pull request.
- A session that commits the record on a ticket branch is caught only at `bernard pull-request`: a graph with no such step is not guarded.
- A ticket cut from the base branch lacks the feature's plan and tickets: the runner copies them from the feature's branch into its working copy as untracked files its git excludes, without the record.
- Amended by ADR-0056: "merges itself" reads "ends on `merge`", and the ticket's pull request is the one that `ready-for-review` opens. `bernard merge` lands the ticket on its merge target, the base branch under `per-ticket`, and `runner.land` is gone. A ticket that ends on `ready-for-review` has no landing, and its dependents stack on it: how its merge is learned is left for later.
