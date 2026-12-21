#!/usr/bin/env bash
# Shows the base branch of each pipeline (ADR-0022): the app's `bugfix` pipeline goes into `develop`, its `feature`
# pipeline into `main`. Draws nothing: it runs the tests that pin it, which need neither Coder nor a token. They
# show that each step's request carries its pipeline's base, that a run records it so that a resumed run keeps it,
# and that `bernard status` finds a feature merged into a base other than `main`. `replay.sh --pipeline bugfix` then
# runs it for real: `feat/<feature>` starts from `develop` and its tickets start from it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

echo "==> the app's bugfix pipeline names its base branch"
grep -n "baseBranch" demo/app/.factory/pipelines.ts

echo "==> every request carries the base branch of its pipeline, and the recorded pipeline keeps it on a resume"
pnpm vitest run packages/orchestrator/test/pipeline.test.ts packages/orchestrator/test/record.test.ts -t 'base branch'

echo "==> the local runner starts a feature from its pipeline's base branch, and fails a feature whose base is missing"
pnpm vitest run packages/cli/test/base-branch.int.test.ts -t 'base branch'

echo "==> bernard status finds a feature merged into a base branch other than main"
pnpm vitest run packages/cli/test/feature/status.int.test.ts -t 'base branch'
