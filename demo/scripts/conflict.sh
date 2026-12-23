#!/usr/bin/env bash
# Shows a branch that conflicts with its target (IDR steps-and-endings). Draws nothing: it runs the integration tests that drive
# `bernard merge` and `bernard ready-for-review` against a bare `origin` and a fake `gh`, which need neither Coder nor a
# token. The target moves under a branch: the command merges it in and goes on; a conflict in files aborts the merge,
# pushes nothing and exits 1 with the class `conflict`, which sends the graph back to `prepare` or `describe`; a pull
# request still conflicting after the merge fails with it too.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

echo "==> a branch that conflicts with its target: failed with the class conflict, the merge aborted and nothing pushed"
pnpm vitest run packages/cli/test/delivery/delivery.int.test.ts -t 'fails with conflict'

echo "==> a pull request that conflicts with its base: the base merged once, pushed and waited on again; failed with conflict when it still conflicts"
pnpm vitest run packages/cli/test/delivery/github.int.test.ts -t 'conflict'
