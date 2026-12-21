#!/usr/bin/env bash
# Shows that a parked ticket is retried from another step of its graph (ADR-0067):
# runs the orchestrator's and the CLI's tests of it. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"

echo "==> code-review ran out of tries and routed to the next step, which failed and parked the ticket; retried from apply-review, the step gets the review's failure"
pnpm vitest run packages/orchestrator/test/retry-from.test.ts -t 'drops the exhausted mark'

echo "==> retried from the step parked, both budgets are refilled and the step gets no failure it was not routed"
pnpm vitest run packages/orchestrator/test/retry-from.test.ts -t 'refills the failure budgets'

echo "==> bernard resume --retry --from runs the step again in the ticket's branch, kept as it was, and records the retry with its from"
pnpm vitest run packages/cli/test/retry-from.int.test.ts

echo "==> the refusals: a step outside the graph's run steps, a ticket that runs, waits for answers, waits at a gate or is done"
pnpm vitest run packages/cli/src/refusal.test.ts -t='--from'
