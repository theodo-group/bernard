#!/usr/bin/env bash
# Shows what a run on Coder that ends undone leaves running (ADR-0082), by running the scenarios of its integration tests
# against a fake `coder`: a run that stalls or fails stops its feature's workspace once it has written its end and
# archived its trace, a signal does the same, a run whose trace is not archived stops it and deletes nothing, the detached
# stop leaves it running while a live process holds the feature's lock, the viewer keeps the last copy of a stopped
# workspace, which holds the run's end, and `bernard resume` and an answer given in the viewer start it again.
# Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli stopping-an-undone-run.int release-host.int run-mirror.int --reporter verbose
