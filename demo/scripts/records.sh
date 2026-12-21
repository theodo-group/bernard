#!/usr/bin/env bash
# Shows that records live on their own branch (ADR-0063), by running the scenarios of the integration test that drives
# `bernard run` on a project with a bare `origin`: its records are on `bernard/records` and none is on the feature's or
# a ticket's branch, which `check-records.sh` asserts on the remote, as `replay.sh` does at its end; the same assertion
# fails when a `feat/*` branch holds a `.pipeline` path. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm exec vitest run --dir packages/cli demo-records.int --reporter verbose
