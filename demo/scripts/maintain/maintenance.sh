#!/usr/bin/env bash
# Shows the `maintenance` pipeline the core ships: prints the workflow `bernard init --forge github` writes, then
# runs the pipeline on a throwaway copy of the demo app, seeded with an outdated dependency, which a fake `pnpm` audits, and a review comment left
# unresolved on a merged pull request of a fake `gh`: what the `scope` step collects, the tickets, and the pull request each
# one leaves open on `main`. The next day finds nothing and ends with no ticket. The sessions are played by a script,
# so it needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/maintain/maintenance.ts
