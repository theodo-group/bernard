#!/usr/bin/env bash
# Shows a feature an older Bernard recorded: writes, in a throwaway project, a record as v0.1.3 wrote it, its
# `plan` returning `openQuestions` rather than decisions, its upstream a list and its ticket graph with no ending, and the trace of its run as v0.1.3 wrote it, and an unfinished
# feature whose agent steps ran skills, as v0.1.4 recorded it, then prints what `bernard optimise digest`,
# `bernard status` and `bernard view` read of them, and how `bernard resume` refuses each, and keeps the viewer up.
# Needs neither Coder nor a token. Usage: old-records.sh [port].
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/old-records.ts "$@"
