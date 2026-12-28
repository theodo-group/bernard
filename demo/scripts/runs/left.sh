#!/usr/bin/env bash
# Shows a step a stopped run left: starts a ticket in a throwaway project with the local runner, stops the
# run from the viewer while the ticket's command runs, then prints `bernard status`, which shows the ticket left at
# its step, and the viewer's GET /api/runs, whose actor view says `running` and which the viewer's home page draws as `left`, as
# the CLI does. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/runs/left.ts "$@"
