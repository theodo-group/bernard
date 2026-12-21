# Who names the branches

Accepted, amended by ADR-0029, ADR-0041 and ADR-0051 · 2026-10-22

## Context

A ticket's branch was named by the runner adapter. The orchestrator passed `stackOn`, the id of the ticket a stacked ticket starts from, and the Coder adapter turned it into `ticket/<feature>-<ticket>`, with the base branch from its own settings (`adapters.runner.base`). A step learned neither: a pull request could not target its base branch, and the demo's `fix-ci` copied the naming convention into its skill, with `main` hard-coded. Each new runner adapter and the forge would derive the same names again.

## Criteria

1. **Named in one place**: every runner adapter, the forge and every skill that needs a base branch would derive the convention again, while only the orchestrator knows which ticket stacks on which.
2. **Shown in the request**: a step learned neither its branch nor its base branch, so a pull request could not target its base branch.
3. **Same on every runner**: a step finds what it needs about git wherever it runs, while git's tracking setup depends on how each runner adapter creates the branch.
4. **Nothing without a consumer**: no project asks for a configurable template for branch names (ADR-0013).

## Options

- **The runner adapter names the branches, as before.** Every adapter, the forge and every skill that needs a base branch derive the convention again, while only the orchestrator knows which ticket stacks on which (1).
- **The orchestrator plans the branches, and every step request carries them.** One function names a ticket's branch, and only the orchestrator knows which ticket stacks on which (1). Every step request carries `branch`, and a ticket's also `baseBranch` (2), so a step finds what it needs about git in its request, wherever it runs (3).
- **The step reads its base branch from git, such as an upstream tracking branch or a git config entry.** It depends on how each runner adapter creates the branch (`--no-track` on Coder, a fresh clone on AFK; 3), and the request does not show it (2).
- **A configurable template for branch names.** No project asks for one (4, ADR-0013). The names come from one function, so adding it later touches nothing else.

## Comparison

| Option | 1. One place | 2. In the request | 3. Every runner | 4. A consumer |
| --- | --- | --- | --- | --- |
| The runner adapter names them | 🔴 | 🔴 | ⚪ | ⚪ |
| The orchestrator plans the branches | 🟢 | 🟢 | 🟢 | 🟢 |
| The step reads git | ⚪ | 🔴 | 🔴 | ⚪ |
| A configurable template | ⚪ | ⚪ | ⚪ | 🔴 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

The orchestrator now plans the branches, and every step request carries them:

- `branch`: the branch the step works on. A ticket's is `ticket/<feature>-<ticket>`; an upstream step works on the project's base branch.
- `baseBranch`, for a ticket: the branch its branch starts from and its pull request targets. That is the branch of the ticket it stacks on, or the project's base branch.
- The project's base branch is `pipeline.baseBranch`, `main` by default, no longer a runner setting: every runner adapter and the forge need it. It is part of the pipeline a run records, so a resumed run keeps it (ADR-0020).
- A ticket's base branch is set when the ticket starts, from what is merged then (ADR-0015), and stays for its whole flow.
- A runner adapter works on `branch`, and creates it from `baseBranch` when the remote does not have it. It no longer knows that tickets stack.
- One function names a ticket's branch. An adapter that needs it outside a request, such as the record reader of a resumed run, calls it.

A step finds what it needs about git in its request, wherever it runs: a long-lived workspace, a fresh clone or a sandbox.

This amends ADR-0015, whose stacked tickets carried `stackOn` for the runner adapter to map.

## Consequences

- `stackOn` leaves the request. The base branch is `baseBranch` on each pipeline, carried on every request, feature steps included; the runner adapters have no setting of it. The local runner checks it when it creates a feature's working copy.
- A skill that opens, syncs or checks a pull request takes its base branch from `baseBranch`. A stacked ticket's pull request targets the branch of the ticket it stacks on, so its diff is its own. Retargeting it once that ticket merges is the forge's.
- Upstream steps still work on the base branch, so their records are pushed to it, which a protected base branch refuses. A branch per feature, which tickets start from and target, would fix it by changing the plan alone.

Amended by ADR-0029: a feature works on its own branch, which its tickets start from and target.

Amended later: the base branch moved from the runner's settings to each pipeline, and every request carries it.

Amended by ADR-0051: under `per-ticket`, an unstacked ticket's `baseBranch` is the pipeline's base branch, not its feature's branch.
