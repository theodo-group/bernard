#!/usr/bin/env bash
# Shows where each pipeline's tickets open their pull requests (ADR-0051): the app's `feature` pipeline is per-feature,
# every ticket going into its feature branch, its `bugfix` pipeline is per-ticket, every ticket going into `develop`.
# It draws nothing: `bernard pipeline` prints the setting of each pipeline, which needs neither Coder nor a token.
# `replay.sh --pipeline bugfix` then runs it for real: the tickets start from `develop`, ticket 01 lands on it, tickets
# 02 and 03 land on it once their gate approved them, and `feat/<feature>` holds the plan and the tickets only.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"

echo "==> the app's bugfix pipeline opens a pull request per ticket"
grep -n "pullRequests" demo/app/.factory/pipelines.ts

echo "==> bernard pipeline prints the pull requests of each pipeline"
node packages/cli/src/bin.ts pipeline --cwd demo/app | grep -E '^## `|^pull requests:'
