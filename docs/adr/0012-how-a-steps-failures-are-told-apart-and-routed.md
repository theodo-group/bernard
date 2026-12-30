# How a step's failures are told apart and routed

Accepted · 2026-10-07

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

Failure classes defined by the project, routed by the overlay. A failed result can carry a failure class, an open string. The overlay maps the classes of a step to the step each failure goes to, and an unmapped class takes the default route. The machine keeps owning the routes (ADR-0005): the step only names what went wrong.

A blocked step waits for a human and never follows a failure route. A crash is the factory's own error: it runs the step again, and spends a budget of its own.

## Consequences

- Every failure a step sends through its routes spends that step's budget, whatever its target.
- A step sent back by a failure receives that failure, and reads its findings in the record (ADR-0019, ADR-0025).
- Nothing checks the class a step returns: a misspelt one takes the default route.
