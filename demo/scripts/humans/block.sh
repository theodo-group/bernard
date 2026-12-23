#!/usr/bin/env bash
# Shows how a human blocks a ticket by hand, by running the scenarios of `bernard block`'s integration test: a ticket
# whose step a stopped run left running is parked with its reason, `bernard status` shows it blocked by a human, and
# `bernard resume --retry` revives it as the next attempt; a run that crashes in that attempt leaves it left by a stopped run after its retry,
# a second `--retry` is refused, and a plain `bernard resume` runs it again; the same for a feature's upstream step, and for the tickets
# that run, which a feature block holds back. A block with no reason, on a feature never run, or on a ticket already
# blocked is refused with nothing committed, and so is a block while the feature's run session drives it on the run
# host, or while the run host cannot tell who drives it; a block goes through when the run host has no run session
# driving it, or when there is no run host to follow. Each scenario prints the `bernard block`, `bernard status` and `bernard resume` it runs, with their output. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
BERNARD_DEMO=1 pnpm exec vitest run --dir packages/cli block.int --reporter verbose
