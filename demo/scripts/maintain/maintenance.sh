#!/usr/bin/env bash
# Shows the `maintenance` pipeline the core ships: prints the workflow `bernard init --forge github` writes, then
# runs `bernard run --pipeline maintenance`, with no feature, on a throwaway copy of the demo app, seeded with an outdated
# dependency, which a fake `pnpm` audits, and a review comment left unresolved on a merged pull request of a fake `gh`:
# the feature it names `maintenance-<date>`, what the `scope` step collects, the tickets, each ending on a report through
# the core segment `ticket-report`, and the pull request each one leaves open on `main`. A second run the same day is named `maintenance-<date>-2` and leaves the records of the first
# as they were. The next day finds nothing and ends with no ticket. The sessions are played by a script, so it needs
# neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/maintain/maintenance.ts
