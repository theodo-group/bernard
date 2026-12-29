# Where a ticket's pull request goes

Accepted · 2026-11-16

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

A setting on `delivery`, `pullRequests`, `per-feature` by default. Under `per-ticket`:

- **An unstacked ticket starts from the pipeline's base branch**, and its pull request targets it. A stacked one keeps its blocker's branch.
- **The feature's documents stay on the feature branch**, whose own pull request holds nothing else.
- **A ticket that merges itself lands on the base branch.** No other ticket makes the factory push that branch: it is the explicit choice of its graph.
- **No watcher on the forge.** A stacked ticket's pull request stays on its blocker's branch until the forge retargets it, when that branch is deleted on merge.

This amends ADR-0022 and ADR-0029: a ticket may start from the base branch.

## Consequences

- A protected base branch is the point of `per-ticket`: the team merges each ticket's pull request.
- A ticket cut from the base branch lacks the feature's plan and tickets: the runner has to give them to its working copy, out of git's sight.
- A ticket that ends on `ready-for-review` has no landing, and its dependents stack on it. How its merge is learned is left open (ADR-0056).
