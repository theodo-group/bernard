# How humans take part in the pipeline

Accepted, amended by ADR-0015 and ADR-0070 · 2026-10-05

## Context

Pi has no UI in headless mode, and in-skill questions are what one existing factory had to override with a dedicated rules prompt for its autonomous runs.

## Criteria

1. **Headless on Pi**: Pi has no UI in headless mode.
2. **No override prompt**: one existing factory had to override in-skill questions with a dedicated rules prompt for its autonomous runs.

## Options

- **Gates as orchestrator states, reviews in pull requests.** Skills never ask a human anything during an autonomous run (1, 2): a gate is a pipeline state the orchestrator pauses on, and reviews happen in pull requests.

## Comparison

| Option | 1. Headless on Pi | 2. No override prompt |
| --- | --- | --- |
| Gates as orchestrator states, reviews in PRs | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Gates as orchestrator states, reviews in pull requests. Skills never ask a human anything during an autonomous run. Instead:

- A gate is a pipeline state the orchestrator pauses on.
- An autonomous step returns open questions in its handoff, and the orchestrator turns them into a gate.
- A conversational step, such as building the migration plan with the dev, is an interactive step a human runs in their harness. The orchestrator waits for its handoff.
- Each gate's policy is a project setting: `block`, or `decide-and-log`.

Reviews of documents and of code use a single gate type, `pr-review`, on the `forge` port. The step opens a PR, the reviewer comments, "request changes" triggers an automatic fix step, and "approve" passes the gate.

## Consequences

- By default there are two human gates: the PRD (the PM reviews a pre-generated PRD in a PR) and the migration plan (built interactively with the dev, who validates it). Everything after that is automatic up to the merge, including applying the humans' review of the final PR.
- Legacy analysis runs automatically. The PM validates it indirectly, by reviewing the PRD built from it.
