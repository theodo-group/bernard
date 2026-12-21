#!/usr/bin/env bash
# Shows how a human starts one ticket afresh, by running the scenarios of `bernard run -t <ticket> --fresh`'s integration test:
# the ticket's working copy goes, its branch is reset to its base and it restarts at its graph's start with its budgets refilled,
# while the sibling ticket keeps its commits and working copy; the records keep the earlier attempts and their step folders, and
# `bernard status` and a new `bernard resume` replay the `fresh` line. The command is refused while another process runs the feature,
# for a done ticket, a ticket not started, a ticket the record does not hold and a feature with no record, with nothing changed.
# Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
BERNARD_DEMO=1 pnpm exec vitest run --dir packages/cli fresh-ticket.int --reporter verbose
