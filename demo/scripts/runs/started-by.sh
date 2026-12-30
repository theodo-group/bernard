#!/usr/bin/env bash
# Shows who started a run: next to the replay's last run in demo/runs, writes a copy of it started by
# someone else, then reads the folder back as the viewer does and checks that the feature lists both names, so that
# `pnpm demo:viewer` shows them on its home page and in its `Started by` select. Without a replayed run, it writes both
# runs in a throwaway folder. Every claim is asserted. Needs neither Coder nor a token. Usage: started-by.sh [runs folder].
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
exec node demo/scripts/runs/started-by.ts "${1:-$DEMO_DIR/runs}"
