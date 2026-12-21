#!/usr/bin/env bash
# Shows that a step is told the failure classes its `onFail` routes apart (ADR-0044): runs the orchestrator's test of
# it. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

echo "==> a step whose onFail routes row-count apart gets failureClasses: [row-count] in its request; default and out-of-scope-write stay out"
cd "$REPO_DIR"
pnpm vitest run packages/orchestrator/test/pipeline.test.ts -t 'tells a step the failure classes its onFail routes apart'
