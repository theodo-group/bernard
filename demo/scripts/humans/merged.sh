#!/usr/bin/env bash
# Shows how a human records the merge of a pull request a gate waits on, by running the scenarios of
# `bernard resume --merged`'s integration test: a document's gate on a pull request, which `--approve` cannot pass, stalls
# the run with the `--merged` command, and `bernard resume --merged` passes it and records `pr.merged` in the feature's
# record; two tickets recorded as merged let a ticket that depends on both start. Each scenario prints the
# `bernard run` and `bernard resume` it runs, with their output. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
BERNARD_DEMO=1 pnpm exec vitest run --dir packages/cli recorded-merge.int --reporter verbose
