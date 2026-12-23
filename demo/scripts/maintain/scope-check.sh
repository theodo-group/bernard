#!/usr/bin/env bash
# Shows the write scope check as a step of its own, by running the scenarios of its integration test on the local
# runner, with a git shim that fails the check's `git diff`: twice, and the check recovers with one session; always,
# and the step blocks with the git error, no crash; then `bernard resume --retry` checks again and routes the outcome,
# with still the one session. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
BERNARD_DEMO=1 pnpm exec vitest run --dir packages/cli scope-check.int --reporter verbose
