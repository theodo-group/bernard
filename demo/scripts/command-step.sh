#!/usr/bin/env bash
# Shows the command step: a shell command or a script of `.factory/scripts/` that runs in the ticket's working copy
# with no harness session. Runs the scenarios of the local runner's tests and prints each one's result: exit 0 passes,
# 1 fails, 75 blocks, 127 and the timeout crash (the timeout kills the command's children), `result.json` carries a
# failure class or a handoff, a malformed one crashes, and a write outside the write scope is restored. Needs neither
# Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli command-step.int --reporter verbose
