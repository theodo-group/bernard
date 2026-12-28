#!/usr/bin/env bash
# Shows a launch the viewer refuses because the tracker's variables are missing: serves a throwaway project whose
# tracker is GitHub with `bernard view`, without GITHUB_TRACKER_REPO and GITHUB_TRACKER_PROJECT, posts /api/run and
# prints the refusal with the guide that fixes it. Serves until Ctrl+C, on http://localhost:4322 unless a port is
# given, so that the page shows the same refusal and its link. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/runs/missing-variables.ts "$@"
