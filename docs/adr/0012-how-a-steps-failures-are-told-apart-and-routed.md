# How a step's failures are told apart and routed

Accepted, amended by ADR-0015, ADR-0044 and ADR-0058 · 2026-10-07

## Context

A step returns `passed`, `failed` or `blocked`. `failed` means the step needs another try. `blocked` means another try is useless until something outside the step changes: an access, an environment, an input or a decision. A crashed harness run is an error of the factory itself, not a step result. These three need different handling, and a pass/fail verdict cannot tell them apart.

## Criteria

1. **Failures, blockers and crashes told apart**: these three need different handling: rework cannot fix a missing access, and it would burn the round budget.
2. **Routes stay in the machine**: the machine owns the routes (ADR-0005), and with them retries, budgets and the drawn pipeline.
3. **Classes fit the project**: each legacy technology fails in its own ways, and a core vocabulary would either be too coarse or carry one project's terms.

## Options

- **Let the step name the next step.** The route would leave the machine, and with it retries, budgets and the drawn pipeline (2).
- **Failure classes defined by the project, routed by the overlay.** A failed or blocked result can carry a failure class, an open string the project defines (3). The overlay maps classes to the ticket step a failure goes back to, and the machine keeps owning the routes (2). A blocked step waits for a human and never follows a failure route, and a crash is retried automatically and not logged as an attempt (1).
- **Failure classes defined by the core.** Each legacy technology fails in its own ways, and a core vocabulary would either be too coarse or carry one project's terms (3).
- **Treat a blocker as a failure.** Rework cannot fix a missing access, and it would burn the round budget (1).

## Comparison

| Option | 1. Told apart | 2. Routes in the machine | 3. Classes fit the project |
| --- | --- | --- | --- |
| The step names the next step | ⚪ | 🔴 | ⚪ |
| Project classes, overlay routes | 🟢 | 🟢 | 🟢 |
| Core failure classes | ⚪ | ⚪ | 🔴 |
| A blocker as a failure | 🔴 | ⚪ | ⚪ |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Failure classes defined by the project, routed by the overlay. A failed or blocked result can carry a failure class, an open string the project defines. The overlay maps classes to the ticket step a failure goes back to, for the steps that already loop (`validate`, `code-review`). An unmapped class takes the core route. The machine keeps owning the routes (ADR-0005); the step only names what went wrong.

Each step result is appended to an attempt log in the pipeline state (ADR-0009).

## Consequences

- A blocked step waits for a human to retry it, and never follows a failure route.
- A crash is retried automatically, then waits for a human. It is not logged as an attempt.
- Every reroute out of a step spends that step's round budget, whatever its target.
- A step receives the failure classes of its previous attempts, so it does not repeat a failed approach.
- A step sent back by a failure receives `failures`, the failed attempts that sent it there: one for a plain step, one per failed lane for a parallel step (ADR-0066). Each holds the failed step and its attempt, the failure class and error, and `handoffDir`, which holds that attempt's handoff in the ticket's record (ADR-0017, ADR-0025). The step reads the findings there (ADR-0019).
