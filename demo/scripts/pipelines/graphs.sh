#!/usr/bin/env bash
# Shows how the `tickets` step learns the ticket graphs (IDR pipeline-graph): the app's pipelines give each graph a
# `description`, the core's `tickets` prompt routes on it, and the `feature` pipeline runs it as it is. It prints
# the descriptions and runs the orchestrator tests of the request's `graphs` and of a wrong graph, which fails the
# step instead of the run. It also prints how each graph ends (IDR steps-and-endings): `storage` on `merge`, `api` on
# `ready-for-review`, `spike` on `report`, and the feature's downstream on `ready-for-review`. It needs neither Coder nor a token. `replay.sh` then routes the tickets for real.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"

echo "==> the app has no tickets prompt of its own besides bugfix-tickets: the core's routes on the descriptions"
ls demo/app/.factory/prompts

echo "==> each graph of the app's pipelines carries its description"
grep -n -A2 -E "^          (api|storage|spike): \{" demo/app/.factory/pipelines.ts

echo "==> the tickets request carries the graphs: name, description, steps with the paths they may write, ending"
pnpm vitest run packages/orchestrator/test/feature-run.test.ts -t 'the graphs in the request of the tickets step'

echo "==> a wrong graph fails the tickets step, which retries with the declared graphs, instead of crashing the run"
pnpm vitest run packages/orchestrator/test/feature-run.test.ts -t 'fails the tickets step on an undeclared graph'

echo "==> each graph ends on merge, ready-for-review or report, and so does the feature's downstream"
grep -n -E "segment: '(merge|ready-for-review)'|^const spike|measure: agent|report: agent|downstream: \{" demo/app/.factory/pipelines.ts
echo "==> the app spreads the core's merge and ready-for-review segments, and swaps only the command of land and publish"
grep -n -E "MERGE_SEGMENT|READY_FOR_REVIEW_SEGMENT" demo/app/.factory/pipelines.ts
echo "==> the endings are checked at load: a graph where DONE follows anything else is refused"
pnpm vitest run packages/contracts/src/pipeline/ending.test.ts
