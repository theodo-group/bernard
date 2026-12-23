#!/usr/bin/env bash
# Shows the viewer's Stop button: starts a long running run in a throwaway project with the local runner,
# serves it with `bernard view` and prints the run `running` in GET /api/runs, posts /api/stop, prints the exit code 143,
# the process gone and no crash line in the ticket's log, then `bernard resume` finishing it and the list showing the
# stopped run `interrupted`. With tmux, it then starts a run session in a tmux run host on a local shell, whose
# lock is not this checkout's, prints it in GET /api/driven, posts /api/stop and prints its process ended with 143;
# without tmux, it skips that phase with a note. Needs neither Coder nor a token.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"

cd "$REPO_DIR"
pnpm build >/dev/null
exec node demo/scripts/runs/stop.ts "$@"
