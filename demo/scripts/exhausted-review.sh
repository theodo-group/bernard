#!/usr/bin/env bash
# Shows that a step reached through an exhausted step keeps its exhausted failure on each of its attempts (ADR-0015):
# runs the orchestrator's tests of it. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

echo "==> the review runs out of tries, the pull request refuses to land twice: each of its attempts gets the review's exhausted failure, before its own last failure, before and after a human retry, in the same run or a resumed one"
cd "$REPO_DIR"
pnpm vitest run packages/orchestrator/test/ticket-delivery.test.ts -t 'after an exhausted review'
