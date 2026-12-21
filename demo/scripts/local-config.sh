#!/usr/bin/env bash
# Shows a developer's local config: `.factory/factory.local.ts` overrides the team's runner,
# harness and models, and refuses any other key. Runs the loader's and the sync's tests. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
echo "==> a local runner merges over the team's, whose other values stay"
pnpm vitest run packages/cli/src/config.test.ts -t 'merges a local runner'
echo "==> a local runner of another type replaces the team's coder runner"
pnpm vitest run packages/cli/src/config.test.ts -t 'replaces the team runner'
echo "==> a local copilot is accepted over a team on claude-code, with the models of its tiers"
pnpm vitest run packages/cli/src/config.test.ts -t 'local copilot'
echo "==> a local harness that does not read the team's files is refused, naming both and those allowed"
pnpm vitest run packages/cli/src/config.test.ts -t 'which does not read'
echo "==> bernard sync never loads the local config, and writes the same files and lock"
pnpm vitest run packages/cli/src/sync/sync.test.ts -t 'never loads the local config'
echo "==> a key the team owns is refused, naming the file and the key"
pnpm vitest run packages/cli/src/config.test.ts -t 'naming the key and the file'
