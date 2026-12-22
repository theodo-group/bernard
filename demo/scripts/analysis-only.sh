#!/usr/bin/env bash
# Shows a pipeline that delivers no ticket (ADR-0078): the app's `audit` pipeline audits, passes the gate that approves and logs the
# audit, then ends the feature on the core's `report` skill, with no `tickets` step and no downstream. It draws the
# pipeline, runs the loader's tests that refuse an upstream with neither a `tickets` step nor a step reaching `DONE`,
# and the orchestrator's tests of a feature that ends on `report` and on `ready-for-review`. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

echo "==> the app's audit pipeline: audit, a gate, then report, which DONE follows"
sed -n '/^    audit: {/,/^    },/p' demo/app/.factory/pipelines.ts | sed 's/^/    /'

echo "==> bernard pipeline draws its feature graph: no tickets step, no DELIVER, no Downstream"
feature=$(node packages/cli/src/bin.ts pipeline --cwd demo/app --pipeline audit | sed -n '/^## `audit`/,/^### Ticket/p' | sed '$d')
echo "$feature"
if grep -nE '^\| `tickets`|DELIVER|^### Downstream' <<<"$feature"; then
  echo "the audit pipeline draws a tickets step, DELIVER or a downstream" >&2
  exit 1
fi

echo "==> the load refuses an upstream with no tickets step that never reaches DONE"
pnpm vitest run packages/contracts/src/upstream-problems.test.ts -t 'is required when no step reaches DONE'
pnpm vitest run packages/contracts/src/config-checks.test.ts -t 'no tickets step and no step reaching DONE'

echo "==> the feature ends on report, then on ready-for-review: no ticket tracked, no ticket run, no downstream"
pnpm vitest run packages/orchestrator/test/feature-run.test.ts -t 'ends on (report after its gate|ready-for-review: it opens)'
