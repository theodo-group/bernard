#!/usr/bin/env bash
# Shows the workspace limit: runs a feature of three independent tickets in a throwaway project with the local runner
# and `maxWorkspaces: 3`, whose feature workspace takes one slot, so two tickets build and the third queues. Prints
# `bernard status` with that ticket queued for a workspace slot, then in progress, waits for the run to exit 0, and checks
# the recording of the workspaces that ran against the limit. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/runs/workspaces/queue.ts "$@"
