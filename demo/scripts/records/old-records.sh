#!/usr/bin/env bash
# Shows a feature an older Bernard recorded: writes, in a throwaway project, a record as v0.1.3 wrote it, its
# `plan` returning `openQuestions` rather than decisions, its upstream a list and its ticket graph with no ending, and the trace of its run as v0.1.3 wrote it, and an unfinished
# feature whose agent steps ran skills, as v0.1.4 recorded it, and a feature whose optimise.json v0.1.3 wrote, then
# prints what `bernard optimise digest`, `bernard status` and `bernard view` read of them, and how `bernard resume`
# refuses each, checks the digest analyses that feature again until a file in today's format replaces its optimise.json,
# and keeps the viewer up at a terminal.
# Needs neither Coder nor a token. Usage: old-records.sh [port].
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/records/old-records.ts "$@"
