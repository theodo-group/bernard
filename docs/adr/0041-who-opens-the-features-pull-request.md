# Who opens the feature's pull request, and how a ticket reaches it

Superseded by ADR-0036 and ADR-0056 · 2026-11-02

## Context

Each ticket opens its own pull request, `ticket/<feature>-<ticket>` to `feat/<feature>-<slug>` (ADR-0029), then the team opens a second one, the feature branch to the base branch, by hand: Bernard never opens it. With no human gate on a ticket, the same change is reviewed twice, once as the ticket's pull request and once as part of the feature's. A graph with a gate after `pull-request` (ADR-0015) still needs the ticket's pull request, since the gate is the review of it.

## Criteria

1. **One review per change**: a change is reviewed once, in one pull request.
2. **History kept**: no force push, the commits of the tickets stay.
3. **Parallel tickets both land**: tickets that finish at the same time neither lose nor block each other.
4. **A gate keeps its meaning**: a graph with a gate after `pull-request` still hands the ticket's pull request to the team.
5. **Nothing without a consumer**: no port or service that no code uses yet (ADR-0013).

## Options

- **Today: a pull request per ticket, then one for the feature by hand.** Fails 1 whenever a ticket has no gate, and the feature's pull request is never opened by the factory. Meets 2 to 5.
- **A pull request per ticket only.** The feature's pull request disappears, and the team merges each ticket. Meets 4 and 5, fails 1 for a ticket with no gate (it is a review of nothing the team wants), and leaves the feature with no pull request to the base branch.
- **Merge mode and gate mode, as the graph decides.** A graph with no gate after `pull-request` merges its tickets into the feature branch itself, with no ticket pull request. A graph with a gate keeps the ticket's pull request, merged by the team. In both, the factory opens and keeps the feature's pull request. Meets 1, 2, 4 and 5; meets 3 with a fast-forward push retried after a merge when the feature branch moved.
- **The orchestrator merges with the forge's merge API.** Meets 1 and 4, but needs the forge port, which has no other consumer yet (5), and the API merges or squashes by the forge's rules, so 2 and 3 depend on them.
- **A squash of the ticket branch into the feature branch.** Meets 1 and 3, but a squash rewrites the ticket's commits and its record, so fails 2.

## Comparison

| Option | 1. One review per change | 2. History kept | 3. Parallel tickets land | 4. A gate keeps its meaning | 5. Nothing without a consumer |
| --- | --- | --- | --- | --- | --- |
| Today's two pull requests | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| A pull request per ticket only | 🔴 | 🟢 | 🟢 | 🟢 | 🟢 |
| Merge mode and gate mode | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |
| The forge's merge API | 🟢 | 🟠 | 🟠 | 🟢 | 🔴 |
| A squash of the ticket branch | 🟢 | 🔴 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Merge mode and gate mode, as the graph decides. Bernard opens and keeps one pull request per feature, `feat/<feature>-<slug>` to the base branch, whoever the tickets are.

- **Merge mode**: a graph with a step that runs the `pull-request` skill and no gate, of any policy, reachable from it by `onPass` edges (`mergesItself` in `packages/contracts/src/pipeline.ts`). A `decide-and-log` gate is a gate: it approves without merging, so the ticket's pull request stays. The ticket has no pull request: `bernard pull-request`, which the `pull-request` skill runs, merges the feature branch into the ticket's, pushes it, then fast-forwards `HEAD` into the feature branch. Rejected because the feature branch moved, it fetches, merges and tries again, five rounds at most, never by force, and stops with `LAND_MOVED` when the last round finds it moved again. Any other refusal of the push stops at once with `LAND_REFUSED`, as it does for `landScript`. A conflict stops with `MERGE_CONFLICT`. When the feature's pull request conflicts with its base, the command also merges the feature's base into the feature branch (a merge, never a rebase, and never on every landing), pushes, lands again and waits again, once per run; a pull request still conflicting stops with `CI_CONFLICT`, exit 9. For a `per-ticket` pipeline the feature branch holds only the plan and the tickets, so it merges nothing and stops on `CI_CONFLICT`. In gate mode the ticket's own base is merged the same way, never `main`. It then opens or updates the feature's pull request and waits for its checks. On `DONE` the runner deletes the ticket's branch.
- **Gate mode**: nothing changes for the ticket (its pull request targets its `baseBranch`, a human merges it); `bernard pull-request` also opens or updates the feature's pull request.
- A ticket that merges itself counts as merged at `DONE`, and its dependents start once its landing on the feature branch succeeded (the run records a `landed` line in the feature's record, then sends `ticket.landed`: a replay, `bernard status`'s included, starts them from that line), from the feature branch, and never stack. A landing that fails starts none. One that merges itself and depends on a ticket done but not merged is refused, since it would carry that ticket's unreviewed commits into the feature branch.
- The feature's pull request has a Conventional Commits title from the plan, set at creation only (a human's edit survives), the plan's path and the line that closes the feature's issue, if the project writes one (the `feature.closes` slot), set at creation too, a table of the feature's tickets between `<!-- tickets -->` markers, which every ticket rewrites from the feature's record (each ticket's title from the `tickets` step, and whether it landed), and one section per ticket between `<!-- ticket:<id> -->` markers, which only that ticket rewrites, in the shape of the `pull-request` skill's template. `bernard pull-request` reads the description again after an edit and retries when another ticket's edit won.
- A ticket's request carries `merge`, `perTicket` (ADR-0051), `featureBranch`, `featureTrackerKey` (from the orchestrator) and `featureBase` (from the orchestrator: the pipeline's `baseBranch`, ADR-0022).

## Consequences

- Amends ADR-0029: the team no longer opens the feature's pull request.
- Amends ADR-0015: a graph without a gate after `pull-request` merges itself, and the dependents of such a ticket never stack.
- Amends ADR-0022: a ticket's request gains `merge`, `featureBranch`, `featureTrackerKey` and `featureBase`.
- Amends ADR-0036: `bernard pull-request` has a merge mode and drives the feature's pull request.
- The feature branch holds every merged ticket's commits and record, and no `ticket/<feature>-*` branch remains once a ticket landed: `bernard status` and a resumed run read a landed ticket's record on the feature branch.
- The plan's commit must be on the feature branch before any ticket starts, so that the feature's pull request has a diff.
- Two tickets that edit the same file conflict, and the session resolves it as for a base branch.
- A feature's pull request that falls behind a moving base is brought up to date by the next ticket that merges itself, instead of staying conflicting with no check.
- Every forge gets both modes through the forge port (ADR-0027). Azure DevOps cuts a description at 4,000 characters, so each ticket's section stays a few lines.
- Amended by ADR-0056: merge mode and gate mode are the graph's ending. A graph that ends on `merge` lands its tickets, with `bernard merge`, and a graph that ends on `ready-for-review` hands each ticket's pull request to the team. `mergesItself`, the request's `merge` field and `bernard pull-request` are gone, and so is a ticket's landing at `DONE` done by the runner: a ticket lands when its graph ends on `merge`, known at load.
- Amended by ADR-0056: the feature's pull request is opened and kept by the feature's `downstream`, which runs on the feature's branch once every ticket is `DONE`, and no longer by its tickets. Its description is rewritten whole from the `featureSection` of `describe`'s `description`, of the kind `feature`: the per-ticket sections, the table of tickets and their markers are gone.
