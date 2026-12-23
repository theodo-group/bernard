#!/usr/bin/env bash
# Shows a run in the viewer from the moment it opens: opens a run in a throwaway project with the jsonl adapter,
# writes the `environment` events of a workspace being created, serves it with `bernard view` and prints GET /api/runs,
# where the run shows under its feature as `preparing` with its environment line, then writes the run's pipeline and
# prints it `running`. On http://localhost:4322 unless a port is given. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/runs/preparing.ts "$@"
