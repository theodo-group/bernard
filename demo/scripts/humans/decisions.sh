#!/usr/bin/env bash
# Shows how a human confirms or changes an agent's decisions under the default `block` policy: runs a throwaway
# project with the local runner, whose `plan` step returns two decisions and waits; `bernard resume --keep` keeps
# both, and the run goes on without running `plan` again. Ticket 01's `build` step then returns one decision and
# waits; `bernard resume -t 01 --answer` changes it, and `build` runs again, its request holding the answers. Prints
# each command with its output. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/humans/decisions.ts "$@"
