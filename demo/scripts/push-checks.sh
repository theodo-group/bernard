#!/usr/bin/env bash
# Shows whether `bernard merge` waits for the checks of a push (IDR steps-and-endings), `adapters.forge.waitForPushChecks` of the
# config, and again for the commit that merges a target that moved while the branch landed. Draws nothing: it runs the integration tests that drive `bernard merge` against a bare `origin` and a fake
# `gh`, which need neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$REPO_DIR"

echo "==> waitForPushChecks: true, the default: merge waits for the checks of the pushed commit, and is blocked when none registers"
pnpm vitest run packages/cli/test/delivery/github.int.test.ts -t 'checks of the pushed commit|no check is registered for the push'

echo "==> the target moved while the branch landed: merge merges it again, and waits for the checks of that new commit before it lands"
pnpm vitest run packages/cli/test/delivery/delivery.int.test.ts -t 'the commit that merges the moved base'

echo "==> waitForPushChecks: false: merge lands the branch without calling the forge"
pnpm vitest run packages/cli/test/delivery/github.int.test.ts packages/cli/test/delivery/delivery.int.test.ts -t 'does not wait for the checks of a push'
